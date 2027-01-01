// ZIP sin compresión (método «stored»): alcanza para juntar varios CSV en una sola descarga, sin dependencias.
// Formato: https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT (secciones 4.3.7, 4.3.12 y 4.3.16).

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Fecha y hora en formato MS-DOS (hora local, como las muestran los descompresores). */
function dosDateTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

const UTF8_NAMES = 0x0800; // bit 11: los nombres de archivo están en UTF-8

/** files: [{ name, data }] con data string (se guarda en UTF-8) o Uint8Array. Devuelve un Blob application/zip. */
export function makeZip(files, when = new Date()) {
  const enc = new TextEncoder();
  const { time, date } = dosDateTime(when);
  const local = [];
  const central = [];
  let offset = 0;

  for (const file of files) {
    const name = enc.encode(file.name);
    const isPrecompressed = file.compressedData instanceof Uint8Array;
    const data = isPrecompressed ? file.compressedData : typeof file.data === "string" ? enc.encode(file.data) : file.data;
    const compressionMethod = isPrecompressed ? file.compressionMethod : 0;
    const uncompressedSize = isPrecompressed ? file.uncompressedSize : data.length;
    const crc = isPrecompressed ? file.crc >>> 0 : crc32(data);

    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true); // firma del encabezado local
    head.setUint16(4, 20, true); // versión necesaria: 2.0
    head.setUint16(6, UTF8_NAMES, true);
    head.setUint16(8, compressionMethod, true);
    head.setUint16(10, time, true);
    head.setUint16(12, date, true);
    head.setUint32(14, crc, true);
    head.setUint32(18, data.length, true); // tamaño comprimido
    head.setUint32(22, uncompressedSize, true);
    head.setUint16(26, name.length, true);
    head.setUint16(28, 0, true); // sin campo extra
    local.push(head, name, data);

    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true); // firma del directorio central
    entry.setUint16(4, 20, true); // hecho por: MS-DOS, versión 2.0
    entry.setUint16(6, 20, true);
    entry.setUint16(8, UTF8_NAMES, true);
    entry.setUint16(10, compressionMethod, true);
    entry.setUint16(12, time, true);
    entry.setUint16(14, date, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, uncompressedSize, true);
    entry.setUint16(28, name.length, true);
    // 30-41: campo extra, comentario, disco, atributos: todo en 0
    entry.setUint32(42, offset, true); // dónde empieza el encabezado local
    central.push(entry, name);

    offset += 30 + name.length + data.length;
  }

  const centralSize = central.reduce((total, part) => total + part.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); // firma del final del directorio central
  end.setUint16(8, files.length, true); // entradas en este disco
  end.setUint16(10, files.length, true); // entradas en total
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);

  return new Blob([...local, ...central, end], { type: "application/zip" });
}
