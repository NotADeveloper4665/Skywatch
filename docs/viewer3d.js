/**
 * SkyWatch Radar Web — Zero-dependency pure WebGL 3D Aircraft Viewer
 * Includes procedural silhouettes (Airliner, Twin Prop C310, Light Prop C172,
 * Cargo C-17, Fighter, Helicopter), dynamic spinning propeller blur discs,
 * wingtip vortices, high-altitude contrails, and atmospheric sky gradient.
 */
(function () {
  const mat4 = {
    identity() {
      const m = new Float32Array(16);
      m[0] = m[5] = m[10] = m[15] = 1;
      return m;
    },
    perspective(fovyRad, aspect, near, far) {
      const f = 1 / Math.tan(fovyRad / 2);
      const nf = 1 / (near - far);
      const m = new Float32Array(16);
      m[0] = f / aspect;
      m[5] = f;
      m[10] = (far + near) * nf;
      m[11] = -1;
      m[14] = 2 * far * near * nf;
      return m;
    },
    lookAt(eye, center, up) {
      let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
      let zlen = Math.hypot(zx, zy, zz) || 1;
      zx /= zlen; zy /= zlen; zz /= zlen;
      let xx = up[1] * zz - up[2] * zy;
      let xy = up[2] * zx - up[0] * zz;
      let xz = up[0] * zy - up[1] * zx;
      let xlen = Math.hypot(xx, xy, xz) || 1;
      xx /= xlen; xy /= xlen; xz /= xlen;
      const yx = zy * xz - zz * xy;
      const yy = zz * xx - zx * xz;
      const yz = zx * xy - zy * xx;
      const m = new Float32Array(16);
      m[0] = xx; m[1] = yx; m[2] = zx; m[3] = 0;
      m[4] = xy; m[5] = yy; m[6] = zy; m[7] = 0;
      m[8] = xz; m[9] = yz; m[10] = zz; m[11] = 0;
      m[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
      m[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
      m[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
      m[15] = 1;
      return m;
    },
    multiply(a, b) {
      const out = new Float32Array(16);
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 4; j++) {
          out[j * 4 + i] =
            a[i] * b[j * 4] +
            a[4 + i] * b[j * 4 + 1] +
            a[8 + i] * b[j * 4 + 2] +
            a[12 + i] * b[j * 4 + 3];
        }
      }
      return out;
    },
    translateScale(tx, ty, tz, sx, sy, sz) {
      const m = mat4.identity();
      m[0] = sx; m[5] = sy; m[10] = sz;
      m[12] = tx; m[13] = ty; m[14] = tz;
      return m;
    },
  };

  function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error("WebGL shader error:", gl.getShaderInfoLog(s));
    }
    return s;
  }

  function link(gl, vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    return p;
  }

  const MESH_VS = `
    uniform mat4 uVp;
    attribute vec3 aPos;
    attribute vec3 aNorm;
    attribute vec3 aCol;
    varying vec3 vNorm;
    varying vec3 vCol;
    void main() {
      vNorm = aNorm;
      vCol = aCol;
      gl_Position = uVp * vec4(aPos, 1.0);
    }
  `;

  const MESH_FS = `
    precision mediump float;
    varying vec3 vNorm;
    varying vec3 vCol;
    void main() {
      vec3 n = normalize(vNorm);
      vec3 sun = normalize(vec3(0.45, 0.72, 0.52));
      float diff = max(dot(n, sun), 0.0);
      float sky = 0.5 + 0.5 * n.y;
      vec3 light = vec3(0.28, 0.34, 0.44) * sky + vec3(0.82, 0.80, 0.76) * diff;
      vec3 col = vCol * light + vec3(0.08, 0.12, 0.18) * (1.0 - abs(n.y)) * 0.4;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `;

  const PROP_VS = `
    uniform mat4 uMvp;
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() {
      vUv = aPos;
      gl_Position = uMvp * vec4(aPos, 0.0, 1.0);
    }
  `;

  const PROP_FS = `
    precision mediump float;
    uniform float uPhase;
    uniform float uBlades;
    uniform float uSpeedNorm;
    uniform vec3 uTipCol;
    varying vec2 vUv;
    void main() {
      float r = length(vUv);
      if (r > 1.0 || r < 0.12) discard;
      float theta = atan(vUv.y, vUv.x);
      float wave = 0.5 + 0.5 * cos((theta - uPhase) * uBlades);
      float sharp = mix(8.5, 2.2, uSpeedNorm);
      float blade = pow(wave, sharp);
      float env = (1.0 - smoothstep(0.9, 1.0, r)) * smoothstep(0.12, 0.24, r);
      float blurDisc = mix(0.06, 0.25, uSpeedNorm);
      float glint = pow(abs(cos(theta - 0.8)), 6.0) * mix(0.06, 0.22, uSpeedNorm);
      float tipRing = smoothstep(0.82, 0.88, r) * (1.0 - smoothstep(0.94, 0.995, r));
      vec3 col = mix(vec3(0.32, 0.36, 0.42) + glint * 0.45, vec3(0.11, 0.13, 0.16), blade * 0.65);
      col = mix(col, uTipCol, tipRing * 0.85);
      float alpha = clamp((blurDisc + blade * mix(0.88, 0.38, uSpeedNorm) + glint * 0.5 + tipRing * 0.32) * env, 0.0, 0.92);
      gl_FragColor = vec4(col, alpha);
    }
  `;

  const TRAIL_VS = `
    uniform mat4 uVp;
    attribute vec3 aPos;
    attribute float aAlpha;
    varying float vAlpha;
    void main() {
      vAlpha = aAlpha;
      gl_Position = uVp * vec4(aPos, 1.0);
    }
  `;

  const TRAIL_FS = `
    precision mediump float;
    uniform vec3 uColor;
    varying float vAlpha;
    void main() {
      gl_FragColor = vec4(uColor, vAlpha);
    }
  `;

  function pushTri(out, x1, y1, z1, x2, y2, z2, x3, y3, z3, col) {
    const ux = x2 - x1, uy = y2 - y1, uz = z2 - z1;
    const vx = x3 - x1, vy = y3 - y1, vz = z3 - z1;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    out.push(x1, y1, z1, nx, ny, nz, col[0], col[1], col[2]);
    out.push(x2, y2, z2, nx, ny, nz, col[0], col[1], col[2]);
    out.push(x3, y3, z3, nx, ny, nz, col[0], col[1], col[2]);
  }

  function pushQuad(out, x1, y1, z1, x2, y2, z2, x3, y3, z3, x4, y4, z4, col) {
    pushTri(out, x1, y1, z1, x2, y2, z2, x3, y3, z3, col);
    pushTri(out, x1, y1, z1, x3, y3, z3, x4, y4, z4, col);
  }

  function addTubeZ(out, rings, segs, cx, cy, colFn) {
    for (let i = 0; i < rings.length - 1; i++) {
      const [z0, rx0, ry0] = rings[i];
      const [z1, rx1, ry1] = rings[i + 1];
      for (let s = 0; s < segs; s++) {
        const a0 = (s / segs) * Math.PI * 2;
        const a1 = ((s + 1) / segs) * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0);
        const c1 = Math.cos(a1), s1 = Math.sin(a1);
        const col = colFn(i, s);
        pushQuad(
          out,
          cx + c0 * rx0, cy + s0 * ry0, z0,
          cx + c1 * rx0, cy + s1 * ry0, z0,
          cx + c1 * rx1, cy + s1 * ry1, z1,
          cx + c0 * rx1, cy + s0 * ry1, z1,
          col
        );
      }
    }
  }

  function buildModel(kind) {
    const out = [];
    const white = [0.93, 0.95, 0.98];
    const belly = [0.76, 0.80, 0.86];
    const dark = [0.16, 0.19, 0.24];
    const glass = [0.12, 0.18, 0.26];
    const accent = kind === "mil" || kind === "cargo" ? [0.56, 0.60, 0.64]
      : kind === "twin_prop" ? [0.14, 0.64, 0.78]
      : kind === "light_prop" ? [0.85, 0.22, 0.20]
      : [0.12, 0.44, 0.82];
    const wing = [0.84, 0.87, 0.91];
    const props = [];
    let tip = { x: 8.6, y: 0.5, z: -1.6 };
    let nozzles = [];

    if (kind === "twin_prop") {
      addTubeZ(out, [
        [4.6, 0.12, 0.12], [3.6, 0.48, 0.42], [2.2, 0.72, 0.68],
        [0.4, 0.74, 0.72], [-1.8, 0.60, 0.64], [-4.4, 0.22, 0.28], [-5.2, 0.08, 0.12]
      ], 16, 0, 0, (ri, s) => ri === 1 && s >= 2 && s <= 6 ? glass : (s >= 10 && s <= 14 ? belly : (ri >= 4 ? accent : white)));
      for (const sd of [-1, 1]) {
        pushQuad(out, sd * 0.6, -0.1, 1.0, sd * 7.2, 0.28, 0.6, sd * 7.2, 0.28, -0.5, sd * 0.6, -0.1, -0.7, wing);
        addTubeZ(out, [[2.5, 0.1, 0.1], [2.2, 0.34, 0.32], [0.6, 0.36, 0.34], [-0.4, 0.18, 0.16]], 12, sd * 2.65, 0.05, (ri) => ri === 0 ? dark : accent);
        addTubeZ(out, [[1.0, 0.05, 0.05], [0.4, 0.19, 0.17], [-0.5, 0.19, 0.17], [-0.95, 0.05, 0.05]], 10, sd * 7.25, 0.28, () => accent);
        pushQuad(out, sd * 0.12, 0.18, -3.8, sd * 2.8, 0.2, -4.1, sd * 2.8, 0.2, -4.9, sd * 0.12, 0.18, -5.0, white);
        props.push({ x: sd * 2.65, y: 0.05, z: 2.62, r: 1.22, blades: 3, yellow: true, phase: sd > 0 ? 1.2 : 0 });
      }
      pushQuad(out, 0, 0.22, -3.2, 0, 0.22, -5.1, 0, 2.2, -5.2, 0, 2.0, -4.2, accent);
      tip = { x: 7.25, y: 0.28, z: -0.5 };
    } else if (kind === "light_prop") {
      addTubeZ(out, [
        [4.1, 0.1, 0.1], [3.5, 0.42, 0.38], [2.4, 0.60, 0.56],
        [0.4, 0.62, 0.60], [-1.8, 0.48, 0.52], [-4.1, 0.18, 0.24], [-4.6, 0.08, 0.12]
      ], 16, 0, 0, (ri, s) => ri === 1 && s >= 2 && s <= 6 ? glass : (ri === 3 && (s === 4 || s === 12) ? accent : (s >= 10 && s <= 14 ? belly : white)));
      for (const sd of [-1, 1]) {
        pushQuad(out, sd * 0.35, 0.52, 0.9, sd * 6.4, 0.62, 0.55, sd * 6.4, 0.62, -0.45, sd * 0.35, 0.52, -0.65, white);
        pushQuad(out, sd * 0.48, -0.25, 0.15, sd * 3.1, 0.56, 0.15, sd * 3.1, 0.56, 0.08, sd * 0.48, -0.25, 0.08, dark);
        pushQuad(out, sd * 0.12, 0.16, -3.4, sd * 2.4, 0.18, -3.65, sd * 2.4, 0.18, -4.45, sd * 0.12, 0.16, -4.55, white);
      }
      pushQuad(out, 0, 0.22, -2.8, 0, 0.22, -4.55, 0, 2.05, -4.65, 0, 1.9, -3.75, accent);
      props.push({ x: 0, y: 0, z: 4.18, r: 1.12, blades: 2, yellow: false, phase: 0 });
      tip = { x: 6.4, y: 0.62, z: -0.45 };
    } else if (kind === "cargo") {
      const gray = [0.58, 0.62, 0.66];
      addTubeZ(out, [
        [7.5, 0.2, 0.2], [6.6, 1.05, 0.95], [4.5, 1.48, 1.42],
        [-3.2, 1.48, 1.42], [-6.8, 0.65, 0.85], [-8.0, 0.25, 0.35]
      ], 16, 0, 0, (ri, s) => ri === 1 && s >= 2 && s <= 6 ? glass : gray);
      for (const sd of [-1, 1]) {
        pushQuad(out, sd * 1.1, 1.25, 2.4, sd * 10.6, 0.8, -2.1, sd * 10.6, 0.8, -3.2, sd * 1.1, 1.25, -1.3, gray);
        pushQuad(out, sd * 10.6, 0.8, -2.1, sd * 10.8, 2.2, -3.0, sd * 10.8, 2.2, -3.5, sd * 10.6, 0.8, -3.2, accent);
        for (const ex of [3.5, 6.2]) {
          addTubeZ(out, [[2.0 - ex * 0.22, 0.44, 0.44], [-0.4 - ex * 0.22, 0.38, 0.38]], 12, sd * ex, 0.42, () => dark);
          nozzles.push({ x: sd * ex, y: 0.42, z: -0.5 - ex * 0.22 });
        }
        pushQuad(out, sd * 0.2, 4.4, -7.2, sd * 4.4, 4.4, -8.3, sd * 4.4, 4.4, -9.2, sd * 0.2, 4.4, -8.5, gray);
      }
      pushQuad(out, 0, 1.1, -4.6, 0, 0.7, -8.4, 0, 4.55, -8.6, 0, 4.55, -6.9, gray);
      tip = { x: 10.6, y: 0.8, z: -3.0 };
    } else if (kind === "mil") {
      const tac = [0.46, 0.50, 0.56];
      addTubeZ(out, [
        [6.5, 0.08, 0.08], [4.8, 0.42, 0.34], [2.4, 0.72, 0.52],
        [-2.8, 0.78, 0.52], [-5.4, 0.52, 0.38]
      ], 14, 0, 0, (ri, s) => ri === 1 && s >= 2 && s <= 6 ? glass : tac);
      for (const sd of [-1, 1]) {
        pushQuad(out, sd * 0.65, 0.0, 1.6, sd * 5.2, 0.0, -1.9, sd * 5.2, 0.0, -2.7, sd * 0.65, 0.0, -2.9, tac);
        pushQuad(out, sd * 0.45, 0.2, -3.2, sd * 0.45, 0.2, -5.2, sd * 1.15, 2.1, -5.3, sd * 1.15, 1.9, -4.4, tac);
        pushQuad(out, sd * 0.55, 0.0, -3.6, sd * 2.8, 0.0, -4.9, sd * 2.8, 0.0, -5.5, sd * 0.55, 0.0, -5.3, tac);
        nozzles.push({ x: sd * 0.38, y: 0.0, z: -5.4 });
      }
      tip = { x: 5.2, y: 0.0, z: -2.6 };
    } else if (kind === "heli") {
      addTubeZ(out, [
        [3.4, 0.2, 0.2], [2.2, 0.72, 0.65], [-1.0, 0.72, 0.65],
        [-2.6, 0.26, 0.28], [-6.2, 0.14, 0.16]
      ], 12, 0, 0, (ri, s) => ri <= 1 && s >= 1 && s <= 6 ? glass : accent);
      pushQuad(out, 0, 0.1, -5.4, 0, 0.1, -6.2, 0, 1.5, -6.5, 0, 1.4, -5.8, accent);
      pushQuad(out, -4.4, 1.25, -0.15, 4.4, 1.25, -0.15, 4.4, 1.25, 0.15, -4.4, 1.25, 0.15, dark);
      pushQuad(out, -0.15, 1.25, -4.4, 0.15, 1.25, -4.4, 0.15, 1.25, 4.4, -0.15, 1.25, 4.4, dark);
      tip = { x: 0.1, y: 0.1, z: -6.2 };
    } else {
      // Upgraded passenger airliner (B737 / A320)
      addTubeZ(out, [
        [8.4, 0.12, 0.12], [7.8, 0.56, 0.52], [6.6, 0.88, 0.86],
        [4.8, 0.94, 0.94], [-3.8, 0.94, 0.94], [-6.6, 0.56, 0.62], [-8.2, 0.14, 0.22]
      ], 20, 0, 0, (ri, s) => {
        if (ri === 1 && s >= 3 && s <= 7) return glass;
        if (s >= 12 && s <= 17) return belly;
        if (ri >= 5) return accent;
        return white;
      });
      for (const sd of [-1, 1]) {
        pushQuad(out, sd * 0.85, -0.18, 2.0, sd * 8.6, 0.55, -1.9, sd * 8.6, 0.55, -2.7, sd * 0.85, -0.18, -1.5, wing);
        // Sharklet / winglet
        pushQuad(out, sd * 8.6, 0.55, -1.9, sd * 8.9, 1.75, -2.65, sd * 8.9, 1.75, -3.05, sd * 8.6, 0.55, -2.7, accent);
        // Underwing high-bypass turbofan
        addTubeZ(out, [[1.8, 0.56, 0.56], [1.65, 0.64, 0.64], [0.0, 0.60, 0.60], [-0.85, 0.44, 0.44]], 14, sd * 2.95, -0.58, (ri) => ri === 0 ? [0.78, 0.82, 0.86] : (ri === 3 ? dark : accent));
        // Horizontal stabilizer
        pushQuad(out, sd * 0.25, 0.15, -5.8, sd * 3.4, 0.42, -7.2, sd * 3.4, 0.42, -7.9, sd * 0.25, 0.15, -7.6, wing);
        nozzles.push({ x: sd * 2.95, y: -0.58, z: -0.95 });
      }
      pushQuad(out, 0, 0.55, -5.2, 0, 0.55, -7.9, 0, 3.35, -8.3, 0, 3.25, -6.9, accent);
      tip = { x: 8.9, y: 1.75, z: -2.9 };
    }

    return { verts: new Float32Array(out), count: out.length / 9, props, tip, nozzles };
  }

  let gl = null, rafId = 0, meshProg, propProg, trailProg, quadBuf;
  let model = null, modelBuf = null;
  let yaw = 0.65, pitch = 0.24, dist = 19, camMode = "orbit";
  let dragging = false, lastX = 0, lastY = 0;
  let speedKt = 120, altFt = 5000, phase = 0, lastT = 0;

  function init(canvas) {
    gl = canvas.getContext("webgl", { antialias: true, alpha: false });
    if (!gl) return false;
    meshProg = link(gl, MESH_VS, MESH_FS);
    propProg = link(gl, PROP_VS, PROP_FS);
    trailProg = link(gl, TRAIL_VS, TRAIL_FS);

    quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    canvas.addEventListener("pointerdown", (e) => { dragging = true; lastX = e.clientX; lastY = e.clientY; });
    window.addEventListener("pointerup", () => { dragging = false; });
    window.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      yaw -= (e.clientX - lastX) * 0.009;
      pitch = Math.max(-0.55, Math.min(1.15, pitch + (e.clientY - lastY) * 0.007));
      lastX = e.clientX; lastY = e.clientY;
    });
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      dist = Math.max(8, Math.min(42, dist + e.deltaY * 0.015));
    }, { passive: false });

    return true;
  }

  function frame(now) {
    if (!gl || !model) return;
    const dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 0.016;
    lastT = now;

    const canvas = gl.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(canvas.clientWidth * dpr);
    const h = Math.floor(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w; canvas.height = h;
    }
    gl.viewport(0, 0, w, h);

    // Sky-gradient-inspired clear color based on altitude
    const strato = Math.max(0, Math.min(1, (altFt - 15000) / 35000));
    gl.clearColor(0.24 * (1 - strato) + 0.04 * strato, 0.48 * (1 - strato) + 0.09 * strato, 0.78 * (1 - strato) + 0.20 * strato, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);

    if (camMode === "chase") {
      yaw += (Math.PI - yaw) * 0.08;
      pitch += (0.18 - pitch) * 0.08;
    } else if (!dragging) {
      yaw += dt * 0.22;
    }

    const eye = [
      Math.sin(yaw) * Math.cos(pitch) * dist,
      Math.sin(pitch) * dist,
      Math.cos(yaw) * Math.cos(pitch) * dist,
    ];
    const proj = mat4.perspective(46 * Math.PI / 180, w / Math.max(1, h), 0.2, 200);
    const view = mat4.lookAt(eye, [0, 0.2, 0], [0, 1, 0]);
    const vp = mat4.multiply(proj, view);

    // Draw aircraft mesh
    gl.useProgram(meshProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(meshProg, "uVp"), false, vp);
    gl.bindBuffer(gl.ARRAY_BUFFER, modelBuf);
    const stride = 9 * 4;
    const pLoc = gl.getAttribLocation(meshProg, "aPos");
    const nLoc = gl.getAttribLocation(meshProg, "aNorm");
    const cLoc = gl.getAttribLocation(meshProg, "aCol");
    gl.enableVertexAttribArray(pLoc);
    gl.enableVertexAttribArray(nLoc);
    gl.enableVertexAttribArray(cLoc);
    gl.vertexAttribPointer(pLoc, 3, gl.FLOAT, false, stride, 0);
    gl.vertexAttribPointer(nLoc, 3, gl.FLOAT, false, stride, 12);
    gl.vertexAttribPointer(cLoc, 3, gl.FLOAT, false, stride, 24);
    gl.drawArrays(gl.TRIANGLES, 0, model.count);
    gl.disableVertexAttribArray(pLoc);
    gl.disableVertexAttribArray(nLoc);
    gl.disableVertexAttribArray(cLoc);

    // Draw wingtip vortices & high-altitude contrails
    const trailPts = [];
    const segs = 14;
    for (const sd of [-1, 1]) {
      for (let i = 0; i < segs; i++) {
        const t = i / (segs - 1);
        trailPts.push(sd * model.tip.x, model.tip.y + Math.sin(now * 0.002 + i * 0.4) * 0.06 * t, model.tip.z - t * 14, (1 - t) * (1 - t) * 0.45);
      }
    }
    const contrailOn = altFt >= 21000 && model.nozzles.length > 0;
    const trailBuf = gl.createBuffer();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.useProgram(trailProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(trailProg, "uVp"), false, vp);
    gl.uniform3f(gl.getUniformLocation(trailProg, "uColor"), 0.94, 0.97, 1.0);
    gl.bindBuffer(gl.ARRAY_BUFFER, trailBuf);
    const tpLoc = gl.getAttribLocation(trailProg, "aPos");
    const taLoc = gl.getAttribLocation(trailProg, "aAlpha");
    gl.enableVertexAttribArray(tpLoc);
    gl.enableVertexAttribArray(taLoc);

    const vortexData = new Float32Array(trailPts);
    gl.bufferData(gl.ARRAY_BUFFER, vortexData, gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(tpLoc, 3, gl.FLOAT, false, 16, 0);
    gl.vertexAttribPointer(taLoc, 1, gl.FLOAT, false, 16, 12);
    gl.drawArrays(gl.LINE_STRIP, 0, segs);
    gl.drawArrays(gl.LINE_STRIP, segs, segs);

    if (contrailOn) {
      const cAlpha = Math.min(1, (altFt - 21000) / 7000) * 0.72;
      for (const n of model.nozzles) {
        const arr = [];
        for (let i = 0; i < segs; i++) {
          const t = i / (segs - 1);
          arr.push(n.x, n.y, n.z - t * 22, (1 - t) * cAlpha);
        }
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.LINE_STRIP, 0, segs);
      }
    }
    gl.disableVertexAttribArray(tpLoc);
    gl.disableVertexAttribArray(taLoc);
    gl.deleteBuffer(trailBuf);

    // Draw dynamic spinning propeller blur discs
    if (model.props.length > 0) {
      phase = (phase + dt * (12 + Math.min(40, speedKt * 0.25))) % (Math.PI * 200);
      const speedNorm = Math.max(0, Math.min(1, (speedKt - 12) / 75));
      gl.useProgram(propProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      const ppLoc = gl.getAttribLocation(propProg, "aPos");
      gl.enableVertexAttribArray(ppLoc);
      gl.vertexAttribPointer(ppLoc, 2, gl.FLOAT, false, 0, 0);
      gl.uniform1f(gl.getUniformLocation(propProg, "uSpeedNorm"), speedNorm);

      for (const pr of model.props) {
        const mvp = mat4.multiply(vp, mat4.translateScale(pr.x, pr.y, pr.z, pr.r, pr.r, 1));
        gl.uniformMatrix4fv(gl.getUniformLocation(propProg, "uMvp"), false, mvp);
        gl.uniform1f(gl.getUniformLocation(propProg, "uPhase"), phase + pr.phase);
        gl.uniform1f(gl.getUniformLocation(propProg, "uBlades"), pr.blades);
        gl.uniform3f(
          gl.getUniformLocation(propProg, "uTipCol"),
          pr.yellow ? 0.96 : 0.90,
          pr.yellow ? 0.80 : 0.93,
          pr.yellow ? 0.18 : 0.97
        );
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.disableVertexAttribArray(ppLoc);
    }

    gl.depthMask(true);
    gl.disable(gl.BLEND);
    rafId = requestAnimationFrame(frame);
  }

  window.SkyWatchViewer3D = {
    open(canvas, kind, spdKt, alt) {
      if (!gl && !init(canvas)) return false;
      speedKt = Number(spdKt) || 120;
      altFt = Number(alt) || 5000;
      model = buildModel(kind);
      if (modelBuf) gl.deleteBuffer(modelBuf);
      modelBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, modelBuf);
      gl.bufferData(gl.ARRAY_BUFFER, model.verts, gl.STATIC_DRAW);
      cancelAnimationFrame(rafId);
      lastT = 0;
      rafId = requestAnimationFrame(frame);
      return true;
    },
    setMode(mode) { camMode = mode; },
    close() { cancelAnimationFrame(rafId); rafId = 0; },
  };
})();
