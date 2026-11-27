// ── Minimal Offline QR Code Generator (Byte Mode, ECC-L, Ver 1-6) ────────
// Zero external network requests — keeps room links 100% private.

(function (global) {
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function polyMul(p, q) {
    const out = new Uint8Array(p.length + q.length - 1);
    for (let i = 0; i < p.length; i++) {
      for (let j = 0; j < q.length; j++) {
        out[i + j] ^= gfMul(p[i], q[j]);
      }
    }
    return out;
  }

  function rsGenPoly(ecCount) {
    let g = new Uint8Array([1]);
    for (let i = 0; i < ecCount; i++) {
      g = polyMul(g, new Uint8Array([1, GF_EXP[i]]));
    }
    return g;
  }

  function rsCompute(data, ecCount) {
    const gen = rsGenPoly(ecCount);
    const buf = new Uint8Array(data.length + ecCount);
    buf.set(data);
    for (let i = 0; i < data.length; i++) {
      const factor = buf[i];
      if (factor !== 0) {
        for (let j = 0; j < gen.length; j++) {
          buf[i + j] ^= gfMul(gen[j], factor);
        }
      }
    }
    return buf.slice(data.length);
  }

  // Version specs for ECC-L (1..6): [totalDataCodewords, ecCodewordsPerBlock, alignPos[]]
  const SPECS = {
    1: [19, 7, []],
    2: [34, 10, [6, 18]],
    3: [55, 15, [6, 22]],
    4: [80, 20, [6, 26]],
    5: [108, 26, [6, 30]],
    6: [136, 18, [6, 34]], // 2 blocks for v6 handled below
  };

  function chooseVersion(byteLen) {
    for (let v = 1; v <= 5; v++) {
      // 4 bits mode + 8 bits len + data + 4 bits terminator -> max bytes = totalData - 2
      if (byteLen + 2 <= SPECS[v][0]) return v;
    }
    return 6;
  }

  function buildCodewords(bytes, version) {
    const [totalData, ecPerBlock] = SPECS[version];
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };

    pushBits(0b0100, 4); // Byte mode
    pushBits(bytes.length, 8);
    for (const b of bytes) pushBits(b, 8);
    for (let i = 0; i < 4 && bits.length < totalData * 8; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      data.push(v);
    }
    const pads = [0xec, 0x11];
    let p = 0;
    while (data.length < totalData) {
      data.push(pads[p++ % 2]);
    }

    if (version < 6) {
      const ec = rsCompute(new Uint8Array(data), ecPerBlock);
      return [...data, ...ec];
    }
    // Version 6 ECC-L has 2 blocks of 68 data + 18 EC each
    const b1 = data.slice(0, 68);
    const b2 = data.slice(68, 136);
    const e1 = rsCompute(new Uint8Array(b1), 18);
    const e2 = rsCompute(new Uint8Array(b2), 18);
    const interleaved = [];
    for (let i = 0; i < 68; i++) {
      interleaved.push(b1[i], b2[i]);
    }
    for (let i = 0; i < 18; i++) {
      interleaved.push(e1[i], e2[i]);
    }
    return interleaved;
  }

  function createMatrix(version) {
    const size = version * 4 + 17;
    const m = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
    const fixed = Array.from({ length: size }, () => new Uint8Array(size));

    const setFixed = (r, c, v) => {
      if (r >= 0 && r < size && c >= 0 && c < size) {
        m[r][c] = v ? 1 : 0;
        fixed[r][c] = 1;
      }
    };

    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = r0 + dr;
          const c = c0 + dc;
          if (r < 0 || r >= size || c < 0 || c >= size) continue;
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const border = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const center = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFixed(r, c, inOuter && (border || center));
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Alignment pattern
    const alignPos = SPECS[version][2];
    if (alignPos.length > 0) {
      const r0 = alignPos[1];
      const c0 = alignPos[1];
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const on = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
          setFixed(r0 + dr, c0 + dc, on);
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setFixed(6, i, i % 2 === 0);
      setFixed(i, 6, i % 2 === 0);
    }

    // Dark module & reserve format info areas
    setFixed(size - 8, 8, true);
    for (let i = 0; i < 9; i++) {
      if (!fixed[8][i]) setFixed(8, i, false);
      if (!fixed[i][8]) setFixed(i, 8, false);
    }
    for (let i = size - 8; i < size; i++) {
      if (!fixed[8][i]) setFixed(8, i, false);
      if (!fixed[i][8]) setFixed(i, 8, false);
    }

    return { m, fixed, size };
  }

  function placeData(matrix, codewords) {
    const { m, fixed, size } = matrix;
    const bits = [];
    for (const cw of codewords) {
      for (let i = 7; i >= 0; i--) bits.push((cw >> i) & 1);
    }

    let bitIdx = 0;
    let up = true;
    for (let col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col--;
      for (let i = 0; i < size; i++) {
        const r = up ? size - 1 - i : i;
        for (let dc = 0; dc < 2; dc++) {
          const c = col - dc;
          if (!fixed[r][c]) {
            const bit = bitIdx < bits.length ? bits[bitIdx++] : 0;
            // Mask 0: (r + c) % 2 === 0
            m[r][c] = (r + c) % 2 === 0 ? bit ^ 1 : bit;
          }
        }
      }
      up = !up;
    }

    // Format string for ECC-L (01) + Mask 0 (000) -> 111011111000100
    const fmt = [1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 0, 0, 1, 0, 0];
    const coords1 = [
      [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
      [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
    ];
    for (let i = 0; i < 15; i++) {
      const [r, c] = coords1[i];
      m[r][c] = fmt[i];
    }
    for (let i = 0; i < 7; i++) {
      m[size - 1 - i][8] = fmt[i];
    }
    for (let i = 7; i < 15; i++) {
      m[8][size - 15 + i] = fmt[i];
    }
  }

  global.renderQrToCanvas = function renderQrToCanvas(canvas, text) {
    const bytes = new TextEncoder().encode(text);
    const version = chooseVersion(bytes.length);
    const codewords = buildCodewords(bytes, version);
    const matrix = createMatrix(version);
    placeData(matrix, codewords);

    const { m, size } = matrix;
    const scale = 5;
    const margin = 2;
    const px = (size + margin * 2) * scale;
    canvas.width = px;
    canvas.height = px;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#080808';
    ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = '#00FF9D';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (m[r][c] === 1) {
          ctx.fillRect((c + margin) * scale, (r + margin) * scale, scale, scale);
        }
      }
    }
  };
})(window);
