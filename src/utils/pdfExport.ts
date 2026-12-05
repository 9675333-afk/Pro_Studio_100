export interface PdfSvgPage {
  svgElement: SVGSVGElement;
  widthMm: number;
  heightMm: number;
}

interface RasterizedPage {
  jpegBytes: Uint8Array;
  pxW: number;
  pxH: number;
  widthPt: number;
  heightPt: number;
}

function asciiBytes(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

function rasterizeSvgToJpeg(page: PdfSvgPage): Promise<RasterizedPage> {
  return new Promise((resolve, reject) => {
    const pxPerMm = page.widthMm > 350 || page.heightMm > 350 ? 6 : 7;
    const pxW = Math.max(200, Math.round(page.widthMm * pxPerMm));
    const pxH = Math.max(200, Math.round(page.heightMm * pxPerMm));

    const clone = page.svgElement.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
    clone.setAttribute('width', String(pxW));
    clone.setAttribute('height', String(pxH));
    clone.setAttribute('viewBox', `0 0 ${page.widthMm} ${page.heightMm}`);

    const serializer = new XMLSerializer();
    const svgText = serializer.serializeToString(clone);
    const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = pxW;
        canvas.height = pxH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('Canvas 2D context unavailable'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pxW, pxH);
        ctx.drawImage(img, 0, 0, pxW, pxH);
        URL.revokeObjectURL(url);

        canvas.toBlob(
          async (blob) => {
            if (!blob) {
              reject(new Error('Failed to encode PDF page image'));
              return;
            }
            const buf = await blob.arrayBuffer();
            const ptFactor = 72 / 25.4;
            resolve({
              jpegBytes: new Uint8Array(buf),
              pxW,
              pxH,
              widthPt: Number((page.widthMm * ptFactor).toFixed(2)),
              heightPt: Number((page.heightMm * ptFactor).toFixed(2)),
            });
          },
          'image/jpeg',
          0.92,
        );
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to rasterize SVG page'));
    };
    img.src = url;
  });
}

function buildMultiPagePdfBlob(pages: RasterizedPage[]): Blob {
  const chunks: Uint8Array[] = [];
  let offset = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    offset += bytes.length;
  };
  const pushStr = (s: string) => pushBytes(asciiBytes(s));

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const totalObjects = 2 + pages.length * 3;
  const offsets: number[] = new Array(totalObjects + 1).fill(0);

  const startObj = (id: number) => {
    offsets[id] = offset;
    pushStr(`${id} 0 obj\n`);
  };
  const endObj = () => {
    pushStr('\nendobj\n');
  };

  // 1: Catalog
  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();

  // 2: Pages root
  const pageIds = pages.map((_, idx) => 3 + idx * 3);
  startObj(2);
  pushStr(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  endObj();

  pages.forEach((p, idx) => {
    const pageObjId = 3 + idx * 3;
    const contentObjId = pageObjId + 1;
    const imageObjId = pageObjId + 2;
    const imgName = `/Im${idx + 1}`;

    // Page object
    startObj(pageObjId);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.widthPt} ${p.heightPt}] /Resources << /XObject << ${imgName} ${imageObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>`,
    );
    endObj();

    // Content stream
    const streamCmd = `q\n${p.widthPt} 0 0 ${p.heightPt} 0 0 cm\n${imgName} Do\nQ\n`;
    const streamBytes = asciiBytes(streamCmd);
    startObj(contentObjId);
    pushStr(`<< /Length ${streamBytes.length} >>\nstream\n`);
    pushBytes(streamBytes);
    pushStr('endstream');
    endObj();

    // JPEG Image XObject
    startObj(imageObjId);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${p.pxW} /Height ${p.pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`,
    );
    pushBytes(p.jpegBytes);
    pushStr('\nendstream');
    endObj();
  });

  const xrefOffset = offset;
  pushStr(`xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`);
  for (let id = 1; id <= totalObjects; id++) {
    const offStr = String(offsets[id]).padStart(10, '0');
    pushStr(`${offStr} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}

export async function exportSvgsToPdf(pages: PdfSvgPage[], filenameBase: string): Promise<void> {
  if (pages.length === 0) return;
  const rasterized: RasterizedPage[] = [];
  for (const p of pages) {
    rasterized.push(await rasterizeSvgToJpeg(p));
  }
  const pdfBlob = buildMultiPagePdfBlob(rasterized);
  const url = URL.createObjectURL(pdfBlob);
  const safeBase = filenameBase.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'drawing';
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeBase}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
