// Lecture minimale d'un .docx : archive zip + word/document.xml.
const decodeXml = s => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export function xmlToText(xml) {
  const body = xml.replace(/<w:(del|moveFrom)\b[^>]*>[\s\S]*?<\/w:\1>/g, '').replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '');
  return body.split(/<\/w:p>/).map(p => {
    let out = '';
    for (const m of p.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br|cr|noBreakHyphen)\b[^>]*\/>/g))
      out += m[1] !== undefined ? decodeXml(m[1]) : m[2] === 'tab' ? ' ' : m[2] === 'noBreakHyphen' ? '-' : '\n';
    return out;
  }).join('\n');
}

export async function docxToText(buffer) {
  const v = new DataView(buffer), bytes = new Uint8Array(buffer);
  let e = buffer.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Ce fichier n’est pas un document Word lisible (.docx).');
  let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0; i--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
    const at = v.getUint32(p + 42, true);
    if (new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nl)) === 'word/document.xml') {
      const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
      let data = new Blob([bytes.subarray(from, from + size)]);
      if (method === 8) data = data.stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return xmlToText(await new Response(data).text());
    }
    p += 46 + nl + xl + cl;
  }
  throw new Error('Aucun texte trouvé dans ce document Word.');
}

export async function readPlayFile(file) {
  const buffer = await file.arrayBuffer();
  if (/\.docx$/i.test(file.name)) return docxToText(buffer);
  if (/\.doc$/i.test(file.name)) throw new Error('L’ancien format .doc n’est pas lisible. Enregistrer le fichier en .docx ou .txt.');
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
  catch { return new TextDecoder('windows-1252').decode(buffer); }
}
