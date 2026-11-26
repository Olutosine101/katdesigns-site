// Decode bag.kpk (see pack_model.py) back to a standard GLB ArrayBuffer.
export async function loadKpk(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('model ' + res.status);
  const total = +res.headers.get('content-length') || 7.1e6;
  let got = 0;
  const counted = res.body.pipeThrough(new TransformStream({
    transform(chunk, ctl) { got += chunk.byteLength; if (onProgress) onProgress(Math.min(1, got / total)); ctl.enqueue(chunk); }
  }));
  const ds = counted.pipeThrough(new DecompressionStream('gzip'));
  const buf = new Uint8Array(await new Response(ds).arrayBuffer());
  return decodeKpk(buf);
}

export function decodeKpk(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const hl = dv.getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + hl)));
  const g = head.gltf, views = g.bufferViews, total = g.buffers[0].byteLength;
  const bin = new Uint8Array(total);
  let p = 4 + hl;
  head.chunks.forEach((c, i) => {
    const v = views[i], out = bin.subarray(v.byteOffset, v.byteOffset + v.byteLength);
    if (c.e === 'raw') { out.set(buf.subarray(p, p + v.byteLength)); p += v.byteLength; return; }
    if (c.e === 'idx') {
      const n = c.n, b0 = p, b1 = p + n, b2 = p + 2 * n, b3 = p + 3 * n;
      const o = c.w === 2 ? new Uint16Array(out.buffer, out.byteOffset, n) : new Uint32Array(out.buffer, out.byteOffset, n);
      let prev = 0;
      for (let k = 0; k < n; k++) {
        const z = (buf[b0 + k] | buf[b1 + k] << 8 | buf[b2 + k] << 16 | buf[b3 + k] << 24) >>> 0;
        prev += (z >>> 1) ^ -(z & 1);
        o[k] = prev;
      }
      p += 4 * n; return;
    }
    // vtx: per-component zigzag deltas in byte planes, wrapping at the component width
    const { n, w, c: nc } = c, bits = 8 * w, mask = bits === 8 ? 0xff : 0xffff;
    const odv = new DataView(out.buffer, out.byteOffset, out.byteLength);
    for (let ci = 0; ci < nc; ci++) {
      const lo = p + (ci * w) * n, hi = w === 2 ? lo + n : 0;
      let prev = 0;
      for (let k = 0; k < n; k++) {
        const z = w === 2 ? buf[lo + k] | buf[hi + k] << 8 : buf[lo + k];
        const d = (z >>> 1) ^ -(z & 1);
        prev = (prev + d) & mask;
        const at = (k * nc + ci) * w;
        if (w === 2) odv.setUint16(at, prev, true); else out[at] = prev;
      }
    }
    p += n * nc * w;
  });
  const enc = new TextEncoder();
  let js = enc.encode(JSON.stringify(g));
  const pad = (4 - js.length % 4) % 4;
  const jl = js.length + pad;
  const glb = new Uint8Array(12 + 8 + jl + 8 + total);
  const gv = new DataView(glb.buffer);
  gv.setUint32(0, 0x46546C67, true); gv.setUint32(4, 2, true); gv.setUint32(8, glb.length, true);
  gv.setUint32(12, jl, true); gv.setUint32(16, 0x4E4F534A, true);
  glb.set(js, 20); glb.fill(0x20, 20 + js.length, 20 + jl);
  gv.setUint32(20 + jl, total, true); gv.setUint32(24 + jl, 0x004E4942, true);
  glb.set(bin, 28 + jl);
  return glb.buffer;
}
