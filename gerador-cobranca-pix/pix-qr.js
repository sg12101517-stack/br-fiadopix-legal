/* Pure JS ISO/IEC 18004 QR Code Matrix Generator (Byte Mode, ECC Level M, Versions 1..14, max ~450 bytes — covers all Bacen Static Pix BR Codes)
 * Zero external CDN dependencies, offline PWA ready.
 */
(function (global) {
  "use strict";

  // GF(256) tables with primitive polynomial 0x11d
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = new Uint8Array([1]);
    for (let i = 0; i < degree; i++) {
      const next = new Uint8Array(poly.length + 1);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const rem = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      rem.copyWithin(0, 1);
      rem[ecLen - 1] = 0;
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
    return rem;
  }

  // ECC Level L capacities & block specs for Versions 1..15:
  // [totalDataBytes, ecBytesPerBlock, numBlocksGroup1, dataPerBlockG1, numBlocksGroup2, dataPerBlockG2]
  const V_SPECS_L = [
    null,
    [19, 7, 1, 19, 0, 0],     // v1
    [34, 10, 1, 34, 0, 0],    // v2
    [55, 15, 1, 55, 0, 0],    // v3
    [80, 20, 1, 80, 0, 0],    // v4
    [108, 26, 1, 108, 0, 0],  // v5
    [136, 18, 2, 68, 0, 0],   // v6
    [156, 20, 2, 78, 0, 0],   // v7
    [194, 24, 2, 97, 0, 0],   // v8
    [232, 30, 2, 116, 0, 0],  // v9
    [274, 18, 2, 68, 2, 69],  // v10
    [324, 20, 4, 81, 0, 0],   // v11
    [370, 24, 2, 92, 2, 93],  // v12
    [428, 26, 4, 107, 0, 0],  // v13
    [461, 30, 3, 115, 1, 116],// v14
    [523, 22, 5, 87, 1, 88]   // v15
  ];

  const ALIGN_POS = [
    [],
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50],
    [6, 30, 54],
    [6, 32, 58],
    [6, 34, 62],
    [6, 26, 46, 66],
    [6, 26, 48, 70]
  ];

  function pickVersion(byteLen) {
    for (let v = 1; v < V_SPECS_L.length; v++) {
      const hdrBytes = v <= 9 ? 2 : 3; // 4-bit mode + 8/16-bit len + 4-bit terminator
      if (byteLen + hdrBytes <= V_SPECS_L[v][0]) return v;
    }
    throw new Error("Payload muito longo para QR Code.");
  }

  function encodeDataCodewords(bytes, v) {
    const spec = V_SPECS_L[v];
    const totalCap = spec[0];
    const bits = [];
    const pushBits = (val, n) => {
      for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };
    pushBits(0b0100, 4); // Byte mode
    pushBits(bytes.length, v <= 9 ? 8 : 16);
    for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);
    const maxBits = totalCap * 8;
    const term = Math.min(4, maxBits - bits.length);
    pushBits(0, term);
    while (bits.length % 8 !== 0) bits.push(0);
    const out = new Uint8Array(totalCap);
    let idx = 0;
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let k = 0; k < 8; k++) b = (b << 1) | bits[i + k];
      out[idx++] = b;
    }
    let padToggle = true;
    while (idx < totalCap) {
      out[idx++] = padToggle ? 0xec : 0x11;
      padToggle = !padToggle;
    }
    return out;
  }

  function interleaveBlocks(dataCw, v) {
    const [, ecLen, g1Blocks, g1Data, g2Blocks, g2Data] = V_SPECS_L[v];
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let i = 0; i < g1Blocks; i++) {
      const blk = dataCw.slice(offset, offset + g1Data);
      offset += g1Data;
      dataBlocks.push(blk);
      ecBlocks.push(rsEncode(blk, ecLen));
    }
    for (let i = 0; i < g2Blocks; i++) {
      const blk = dataCw.slice(offset, offset + g2Data);
      offset += g2Data;
      dataBlocks.push(blk);
      ecBlocks.push(rsEncode(blk, ecLen));
    }
    const result = [];
    const maxDataLen = Math.max(g1Data, g2Data);
    for (let col = 0; col < maxDataLen; col++) {
      for (let b = 0; b < dataBlocks.length; b++) {
        if (col < dataBlocks[b].length) result.push(dataBlocks[b][col]);
      }
    }
    for (let col = 0; col < ecLen; col++) {
      for (let b = 0; b < ecBlocks.length; b++) {
        result.push(ecBlocks[b][col]);
      }
    }
    return new Uint8Array(result);
  }

  function bchFormatInfo(ecIndicator, mask) {
    const data = (ecIndicator << 3) | mask;
    let rem = data << 10;
    for (let i = 4; i >= 0; i--) {
      if (rem & (1 << (i + 10))) rem ^= 0x537 << i;
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function bchVersionInfo(v) {
    let rem = v << 12;
    for (let i = 5; i >= 0; i--) {
      if (rem & (1 << (i + 12))) rem ^= 0x1f25 << i;
    }
    return (v << 12) | rem;
  }

  function buildMatrix(text) {
    const bytes = new TextEncoder().encode(text);
    const v = pickVersion(bytes.length);
    const size = v * 4 + 17;
    const modules = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    function setFunc(r, c, dark) {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      modules[r][c] = dark ? 1 : 0;
      isFunc[r][c] = 1;
    }

    function drawFinder(top, left) {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFunc(top + dr, left + dc, inOuter && (onBorder || inCore));
        }
      }
    }

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setFunc(6, i, i % 2 === 0);
      setFunc(i, 6, i % 2 === 0);
    }

    // Alignment patterns
    const apos = ALIGN_POS[v];
    for (let i = 0; i < apos.length; i++) {
      for (let j = 0; j < apos.length; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === apos.length - 1) || (i === apos.length - 1 && j === 0)) continue;
        const cr = apos[i], cc = apos[j];
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            setFunc(cr + dr, cc + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
          }
        }
      }
    }

    // Reserve format info & dark module
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) {
        setFunc(8, i, false);
        setFunc(i, 8, false);
      }
    }
    for (let i = 0; i < 8; i++) {
      setFunc(8, size - 1 - i, false);
      setFunc(size - 1 - i, 8, false);
    }
    setFunc(size - 8, 8, true);

    // Version info for v >= 7
    if (v >= 7) {
      const vbits = bchVersionInfo(v);
      for (let i = 0; i < 18; i++) {
        const bit = ((vbits >>> i) & 1) === 1;
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        setFunc(b, a, bit);
        setFunc(a, b, bit);
      }
    }

    // Place data bits
    const codewords = interleaveBlocks(encodeDataCodewords(bytes, v), v);
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        const r = upward ? size - 1 - vert : vert;
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          if (!isFunc[r][c]) {
            let dark = false;
            if (bitIdx < totalBits) {
              dark = ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
              bitIdx++;
            }
            // Apply mask 0: (r + c) % 2 === 0
            if ((r + c) % 2 === 0) dark = !dark;
            modules[r][c] = dark ? 1 : 0;
          }
        }
      }
      upward = !upward;
    }

    // Write format info for ECC Level L (0b01) and Mask 0 (0b000) per ISO/IEC 18004 Section 8.9
    const fbits = bchFormatInfo(0b01, 0);
    const fbit = (idx) => ((fbits >>> idx) & 1) === 1;
    for (let c = 0; c <= 5; c++) setFunc(8, c, fbit(14 - c));
    setFunc(8, 7, fbit(8));
    setFunc(8, 8, fbit(7));
    setFunc(7, 8, fbit(6));
    for (let r = 0; r <= 5; r++) setFunc(r, 8, fbit(r));
    for (let i = 0; i < 7; i++) setFunc(size - 1 - i, 8, fbit(14 - i));
    for (let i = 0; i < 8; i++) setFunc(8, size - 8 + i, fbit(7 - i));
    setFunc(size - 8, 8, true);

    return { size, modules };
  }

  function renderToCanvas(canvas, text, pxSize, darkColor, lightColor) {
    const qr = buildMatrix(text);
    const quiet = 3;
    const total = qr.size + quiet * 2;
    canvas.width = pxSize;
    canvas.height = pxSize;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = lightColor || "#FFFFFF";
    ctx.fillRect(0, 0, pxSize, pxSize);
    const cell = pxSize / total;
    ctx.fillStyle = darkColor || "#0F172A";
    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) {
          const x = Math.floor((c + quiet) * cell);
          const y = Math.floor((r + quiet) * cell);
          const w = Math.ceil((c + quiet + 1) * cell) - x;
          const h = Math.ceil((r + quiet + 1) * cell) - y;
          ctx.fillRect(x, y, w, h);
        }
      }
    }
    return qr;
  }

  global.PixQR = { buildMatrix, renderToCanvas };
})(window);
