#!/usr/bin/env python3
# Bake Mixamo FBX takes into the people rig's targets: writes src/mocap.js (anims.js mocapPose plays it).
#   python3 tools/mocap/bake.py <folder of .fbx takes>        (needs numpy)
#   python3 tools/mocap/bake.py --selftest                    (checks the FBX rotation orders)
# The takes are the ones in TAKES below: clip id -> (file name without .fbx, loops?). Download a take from Mixamo as
# FBX Binary, skin or no skin, 30 fps, "in place" or not (forward travel becomes the clip's move); add it to TAKES and
# give it a def() in anims.js (MC('id')). Each take's skeleton is scaled leg for leg and arm for arm to the rig's, and
# stored as the rig's own targets (see the head of src/mocap.js), so the rig's IK plays it on any figure.
import sys, os, json, math, base64
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fbx
TAKES = {'jump': ('Jump', False), 'dodge_roll': ('Sprinting Forward Roll', False), 'block': ('Center Block', True),
         'excited': ('Excited', True), 'drop_kick': ('Drop Kick', False), 'knee_combo': ('Flying Knee Punch Combo', False)}

# ---- evaluating a take: world joint positions (and rotations) per frame, metres, Y up, Z forward

TICK = 46186158000
# FBX RotationOrder (FbxEuler::EOrder): eEulerXYZ=0, XZY=1, YZX=2, YXZ=3, ZXY=4, ZYX=5, eSphericXYZ=6 (taken as XYZ).
# 'XYZ' turns about X first, then Y, then Z (each about the parent's fixed axes), so its matrix is Rz·Ry·Rx: for an
# order 'ABC' the matrix is R_C·R_B·R_A. (Pre- and post-rotations are always XYZ, whatever the node's own order.)
ORDERS = ['XYZ', 'XZY', 'YZX', 'YXZ', 'ZXY', 'ZYX', 'XYZ']
def rot(e, order=0):  # FBX euler degrees (x, y, z) in the given rotation order -> 3×3 matrix
    x,y,z = [math.radians(a) for a in e]
    cx,sx,cy,sy,cz,sz = math.cos(x),math.sin(x),math.cos(y),math.sin(y),math.cos(z),math.sin(z)
    A = {'X': np.array([[1,0,0],[0,cx,-sx],[0,sx,cx]]), 'Y': np.array([[cy,0,sy],[0,1,0],[-sy,0,cy]]), 'Z': np.array([[cz,-sz,0],[sz,cz,0],[0,0,1]])}
    o = ORDERS[int(order)] if 0 <= int(order) < len(ORDERS) else 'XYZ'
    return A[o[2]] @ A[o[1]] @ A[o[0]]
def local_rot(m, r):  # a node's local rotation: PreRotation · R(RotationOrder) · PostRotation⁻¹ (FBX's Rpre·R·Rpost⁻¹)
    return rot(m['pre']) @ rot(r, m['order']) @ rot(m['post']).T
def selftest():
    """rot() for every order against rotations built independently (Rodrigues, about each axis in turn), and the
    pre/post composition, on random angles"""
    def axis(ax, deg):  # Rodrigues' rotation about a unit axis
        k = np.array({'X': [1., 0, 0], 'Y': [0, 1., 0], 'Z': [0, 0, 1.]}[ax]); t = math.radians(deg)
        K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
        return np.eye(3) + math.sin(t) * K + (1 - math.cos(t)) * K @ K
    rng = np.random.default_rng(7); bad = 0
    for _ in range(50):
        e = rng.uniform(-180, 180, 3); ang = dict(zip('XYZ', e))
        for i, o in enumerate(ORDERS[:6]):
            # turn about the first axis of the order, then the second, then the third (fixed axes): a vector v goes to
            # R3(R2(R1 v)) — applied step by step to vectors, not composed as matrices
            v = rng.normal(size=3); w = v.copy()
            for ax in o: w = axis(ax, ang[ax]) @ w
            M = rot(e, i)
            if not np.allclose(M @ v, w, atol=1e-9) or not np.allclose(M @ M.T, np.eye(3), atol=1e-9) or abs(np.linalg.det(M) - 1) > 1e-9:
                bad += 1; print('order', o, 'wrong for', e)
        # the orders are really different from one another (unless the angles happen to make two agree)
        Ms = [rot(e, i) for i in range(6)]
        if any(np.allclose(Ms[i], Ms[j], atol=1e-6) for i in range(6) for j in range(i + 1, 6)): bad += 1; print('orders agree for', e)
        # pre/post: Rpre · R · Rpost⁻¹, with pre and post always XYZ
        pre, post = rng.uniform(-90, 90, 3), rng.uniform(-90, 90, 3); oi = int(rng.integers(0, 6))
        m = dict(pre=list(pre), post=list(post), order=oi)
        want = rot(pre, 0) @ rot(e, oi) @ np.linalg.inv(rot(post, 0))
        if not np.allclose(local_rot(m, e), want, atol=1e-9): bad += 1; print('pre/post wrong', e)
    # known values: 90° about one axis, in any order, is that axis' turn; XYZ (90, 90, 0) sends +y to +z, then (about
    # y) +z to +x... checked on the basis vectors
    for i in range(6):
        if not np.allclose(rot([90, 0, 0], i) @ [0, 1, 0], [0, 0, 1], atol=1e-12): bad += 1; print('x90 wrong', i)
    if not np.allclose(rot([90, 90, 0], 0) @ [0, 1, 0], [1, 0, 0], atol=1e-12): bad += 1; print('XYZ (90,90,0) wrong')   # y→z (X), z→x (Y)
    if not np.allclose(rot([90, 90, 0], 3) @ [0, 1, 0], [0, 0, 1], atol=1e-12): bad += 1; print('YXZ (90,90,0) wrong')   # y→y (Y), y→z (X)
    print('rot selftest:', 'ok' if not bad else '%d failures' % bad); return bad == 0
def load(path, fps=30):
    top = {n['name']:n for n in fbx.parse(path)}
    objs = {c['props'][0]:c for c in top['Objects']['ch']}
    models = {}
    for i,o in objs.items():
        if o['name']=='Model':
            P = {p['props'][0]:p['props'][4:] for p in fbx.find(fbx.find(o,'Properties70')[0],'P')} if fbx.find(o,'Properties70') else {}
            models[i] = dict(name=o['props'][1].split('\x00')[0].replace('mixamorig:',''), T=list(P.get('Lcl Translation',[0,0,0])), R=list(P.get('Lcl Rotation',[0,0,0])), pre=list(P.get('PreRotation',[0,0,0])), post=list(P.get('PostRotation',[0,0,0])), order=P.get('RotationOrder',[0])[0], parent=None, curves={})
    cn = {}
    for c in top['Connections']['ch']:
        p = c['props']; k, a, b = p[0], p[1], p[2]
        if k=='OO' and a in models and b in models: models[a]['parent']=b
        if k=='OP' and a in objs and objs[a]['name']=='AnimationCurveNode' and b in models: cn[a]=(b, p[3])
    for c in top['Connections']['ch']:
        p = c['props']
        if p[0]=='OP' and p[1] in objs and objs[p[1]]['name']=='AnimationCurve' and p[2] in cn:
            m, prop = cn[p[2]]; cv = objs[p[1]]
            t = np.array(fbx.find(cv,'KeyTime')[0]['props'][0],dtype=float)/TICK; v = np.array(fbx.find(cv,'KeyValueFloat')[0]['props'][0])
            models[m]['curves'][(prop, p[3][-1])] = (t, v)
    tmax = max(t[-1] for m in models.values() for (t,v) in m['curves'].values())
    n = int(round(tmax*fps))+1; ts = np.arange(n)/fps
    def chan(m, prop, base):
        out = np.tile(np.array(base,float),(n,1))
        for j,ax in enumerate('XYZ'):
            if (prop,ax) in m['curves']: t,v = m['curves'][(prop,ax)]; out[:,j] = np.interp(ts, t, v)
        return out
    order = []; seen=set()
    def visit(i):
        if i in seen or i not in models: return
        if models[i]['parent'] in models: visit(models[i]['parent'])
        seen.add(i); order.append(i)
    for i in models: visit(i)
    W = {}
    for i in order:
        m = models[i]; T = chan(m,'Lcl Translation',m['T']); Rr = chan(m,'Lcl Rotation',m['R'])
        M = np.zeros((n,4,4))
        for f in range(n):
            L = np.eye(4); L[:3,:3] = local_rot(m, Rr[f]); L[:3,3] = T[f]
            M[f] = (W[m['parent']][f] @ L) if m['parent'] in W else L
        W[i] = M
    pos = {models[i]['name']: (W[i][:,:3,3]/100).round(4).tolist() for i in order}
    rotm = {models[i]['name']: W[i][:,:3,:3].round(4).tolist() for i in order if not any(k in models[i]['name'] for k in ('Thumb','Index','Middle','Ring','Pinky','_End'))}
    return dict(fps=fps, frames=n, pos=pos, rot=rotm)

# ---- the rig's targets
RIG_LEG, RIG_ARM, HAND_C = 0.88, 0.5, 0.035
def nz(v): n = np.linalg.norm(v, axis=-1, keepdims=True); return v / np.maximum(n, 1e-9)
def euler_xyz(X, Y, Z):  # three.js Euler 'XYZ' from basis columns
    m13, m23, m33, m12, m11 = Z[:, 0], Z[:, 1], Z[:, 2], Y[:, 0], X[:, 0]
    y = np.arcsin(np.clip(m13, -1, 1)); x = np.arctan2(-m23, m33); z = np.arctan2(-m12, m11)
    return np.unwrap(x), np.unwrap(y), np.unwrap(z)
def bake(d, loop=False, trim=(0, None)):
    P = {k: np.array(v)[trim[0]:trim[1]] for k, v in d['pos'].items()}; n = len(P['Hips']); fps = d['fps']
    L = lambda a, b: np.linalg.norm(P[a][0] - P[b][0])
    s = RIG_LEG / (L('LeftUpLeg', 'LeftLeg') + L('LeftLeg', 'LeftFoot'))
    a = RIG_ARM / (L('LeftArm', 'LeftForeArm') + L('LeftForeArm', 'LeftHand'))
    g = 0.087  # the mocap ankle's height with the foot flat on the floor
    if loop:  # drop the repeated last frame and spread what's left of the seam over the loop
        for k in P: P[k] = P[k][:-1]
        n -= 1
    hip = (P['LeftUpLeg'] + P['RightUpLeg']) / 2
    # the ground travel: a straight line from first to last (z becomes the clip's move; x stays in the clip)
    tr = np.zeros((n, 3)); t = np.arange(n) / fps; dur = n / fps
    if not loop:
        vz = (hip[-1, 2] - hip[0, 2]) / ((n - 1) / fps) if n > 1 else 0
        tr[:, 2] = hip[0, 2] + vz * t; tr[:, 0] = hip[0, 0]
    else:
        vz = 0; tr[:, 0] = hip[:, 0].mean(); tr[:, 2] = hip[:, 2].mean()
    W = lambda p: np.stack([(p[:, 0] - tr[:, 0]) * s, 0.02 + (p[:, 1] - g) * s, (p[:, 2] - tr[:, 2]) * s], 1)
    sh = (P['LeftArm'] + P['RightArm']) / 2
    Y = nz(sh - hip); X = P['LeftArm'] - P['RightArm']; X = nz(X - (X * Y).sum(1, keepdims=True) * Y); Z = np.cross(X, Y)
    rx, ry, rz = euler_xyz(X, Y, Z)
    torso = W(hip)
    hv = nz(P['LeftUpLeg'] - P['RightUpLeg'])
    ch = {'T': torso, 'E': np.stack([rx, ry, rz], 1), 'V': hv}
    toT = lambda v: np.stack([(v * X).sum(1), (v * Y).sum(1), (v * Z).sum(1)], 1)  # world direction -> torso frame
    for side, S, k in (('L', 'Left', 1), ('R', 'Right', -1)):
        wr = P[S + 'Hand']; mid = P[S + 'HandMiddle1']; c = wr + nz(mid - wr) * (HAND_C / a)
        ch['H' + side] = toT(c - P[S + 'Arm']) * a                              # hand centre from the shoulder, torso frame
        sA, el = P[S + 'Arm'], P[S + 'ForeArm']; ln = nz(wr - sA); pe = el - sA; pe = pe - (pe * ln).sum(1, keepdims=True) * ln
        pe = pe / 0.28 + nz(0.35 * k * X - 0.55 * Y - 1.0 * Z) * 0.12                # elbow way (a straight arm: the rig's own)
        pe[:, 0] *= k; ch['P' + side] = pe
        hp, kn, an = P[S + 'UpLeg'], P[S + 'Leg'], P[S + 'Foot']; ln = nz(an - hp); pk = kn - hp; pk = pk - (pk * ln).sum(1, keepdims=True) * ln
        pk = pk / 0.44 + nz(0.12 * k * X + 1.0 * Z) * 0.2; pk[:, 0] *= k; ch['K' + side] = pk
        ch['F' + side] = W(an)
        fv = P[S + 'ToeBase'] - an; pit = np.arctan2(fv[:, 1], np.hypot(fv[:, 0], fv[:, 2]))
        flat = an[:, 1] < g + 0.012; rest = np.median(pit[flat]) if flat.any() else -0.47
        ch['A' + side] = (pit - rest)[:, None]
        ch['D' + side] = nz(mid - wr)
        nrm = np.cross(P[S + "HandIndex1"] - wr, P[S + "HandPinky1"] - wr) * -k; ch['N' + side] = nz(nrm)
    order = ['T', 'E', 'V', 'HL', 'HR', 'PL', 'PR', 'KL', 'KR', 'FL', 'FR', 'AL', 'AR', 'DL', 'DR', 'NL', 'NR']
    M = np.concatenate([ch[k] for k in order], 1)
    if loop:  # the seam: the end eased onto the start
        gap = M[0] - (2 * M[-1] - M[-2]); M = M + np.outer(np.arange(n) / n, gap) * 0  # (mixamo loops close already)
    q = np.round(M * 1000).astype('<i2')
    assert np.abs(M * 1000).max() < 32700, np.abs(M * 1000).max()
    return dict(fps=fps, n=n, ch=M.shape[1], loop=loop, dur=round(n / fps, 4), move=round(float(vz * s), 4),
                data=base64.b64encode(q.tobytes()).decode()), order, M, (X, Y, Z, P)

HEAD = """// Motion-captured takes, retargeted onto the people rig (anims.js mocapPose plays them). Written by tools/mocap/bake.py
// from Mixamo FBX takes (the takes' own skeleton, scaled leg for leg and arm for arm to the rig's), as the rig's own
// targets, so the rig's IK plays them back on any figure the package builds:
//   T torso (hip pivot) position, person frame, the take's straight-line travel taken out (its z speed is `move`)
//   E torso turn (Euler XYZ, unwound), V the hip line (left hip from the right, unit)
//   HL / HR the middle of each hand from its shoulder, torso frame; PL / PR elbow ways, KL / KR knee ways (person
//   frame, written for the left side as Poser poles are); FL / FR feet (Poser.foot places); AL / AR foot pitch (rad, +
//   toes up); DL / DR the way the fingers point, NL / NR the way the palm faces (person frame)
// Each frame is `ch` int16s in thousandths, little-endian, base64; frames at `fps`.
"""
TAIL = """const DEC = new Map();
function decode(tk) {
  let f = DEC.get(tk); if (f) return f;
  const s = typeof atob === 'function' ? atob(tk.data) : Buffer.from(tk.data, 'base64').toString('binary'), dv = new DataView(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) dv.setUint8(i, s.charCodeAt(i));
  f = new Float32Array(s.length / 2); for (let i = 0; i < f.length; i++) f[i] = dv.getInt16(i * 2, true) / 1000;
  DEC.set(tk, f); return f;
}
// ---- the torso's turn, as a quaternion: a curve through Euler angles one by one goes the wrong way round when a take
// tumbles (a roll, a dive: through or near a quarter turn of pitch, where X and Z all but line up and swing about
// fast), so E is curved through the frames' turns as quaternions and handed back as the same Euler XYZ (three.js's
// order, what Poser.body sets), wound to lie nearest the plain Euler curve, so callers see the numbers they always did
const E0 = MOCAP_ORDER.indexOf('E') * 3; // (T and E are three channels each and lead the frame)
const _qa = new Float64Array(4), _qb = new Float64Array(4), _qc = new Float64Array(4), _qd = new Float64Array(4), _qo = new Float64Array(4);
function eulerToQuat(F, o, q) { // Euler XYZ (F[o], F[o+1], F[o+2]) -> q = [x, y, z, w]
  const c1 = Math.cos(F[o] / 2), s1 = Math.sin(F[o] / 2), c2 = Math.cos(F[o + 1] / 2), s2 = Math.sin(F[o + 1] / 2), c3 = Math.cos(F[o + 2] / 2), s3 = Math.sin(F[o + 2] / 2);
  q[0] = s1 * c2 * c3 + c1 * s2 * s3; q[1] = c1 * s2 * c3 - s1 * c2 * s3; q[2] = c1 * c2 * s3 + s1 * s2 * c3; q[3] = c1 * c2 * c3 - s1 * s2 * s3;
  return q;
}
const near = (a, r) => a + 2 * Math.PI * Math.round((r - a) / (2 * Math.PI)); // a, wound to within half a turn of r
function quatToEuler(q, ref, out, o) { // q -> Euler XYZ into out[o..o+2], of the two that give it the one nearest ref
  const [x, y, z, w] = q, m11 = 1 - 2 * (y * y + z * z), m12 = 2 * (x * y - w * z), m13 = 2 * (x * z + w * y);
  const m22 = 1 - 2 * (x * x + z * z), m23 = 2 * (y * z - w * x), m32 = 2 * (y * z + w * x), m33 = 1 - 2 * (x * x + y * y);
  const sy = Math.max(-1, Math.min(1, m13));
  let ex, ey = Math.asin(sy), ez;
  if (Math.abs(sy) < 0.99999) { ex = Math.atan2(-m23, m33); ez = Math.atan2(-m12, m11); }
  else { ez = ref[2]; const s = Math.atan2(m32, m22); ex = sy > 0 ? s - ez : s + ez; } // (pitched a quarter turn: only x ± z is fixed — z kept where it was)
  // the other angles that give the same turn: (x + π, π − y, z + π); each wound near ref, and the closer of the two
  const a0 = near(ex, ref[0]), a1 = near(ey, ref[1]), a2 = near(ez, ref[2]);
  const b0 = near(ex + Math.PI, ref[0]), b1 = near(Math.PI - ey, ref[1]), b2 = near(ez + Math.PI, ref[2]);
  const da = (a0 - ref[0]) ** 2 + (a1 - ref[1]) ** 2 + (a2 - ref[2]) ** 2, db = (b0 - ref[0]) ** 2 + (b1 - ref[1]) ** 2 + (b2 - ref[2]) ** 2;
  if (da <= db) { out[o] = a0; out[o + 1] = a1; out[o + 2] = a2; } else { out[o] = b0; out[o + 1] = b1; out[o + 2] = b2; }
}
const _ref = [0, 0, 0];
// a take's channels at time t (s) into out: a Catmull-Rom curve through the frames (round the end of a loop; held at
// the ends of a one-shot), so the motion between samples is as smooth as through them — the torso's turn (E) through
// the frames' turns as quaternions (each kept on the same side as the one before, the curve's 4-vector normalised)
export function mocapAt(tk, t, out = new Float32Array(tk.ch)) {
  const F = decode(tk), n = tk.n, C = tk.ch, x = t * tk.fps;
  let i = Math.floor(x); const f = x - i;
  const at = (j) => (tk.loop ? ((j % n) + n) % n : Math.max(0, Math.min(n - 1, j))) * C;
  const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2), f2 = f * f, f3 = f2 * f;
  const wa = -0.5 * f3 + f2 - 0.5 * f, wb = 1.5 * f3 - 2.5 * f2 + 1, wc = -1.5 * f3 + 2 * f2 + 0.5 * f, wd = 0.5 * f3 - 0.5 * f2;
  for (let k = 0; k < C; k++) out[k] = wa * F[a + k] + wb * F[b + k] + wc * F[c + k] + wd * F[d + k];
  if (E0 >= 0 && E0 + 3 <= C) {
    const qa = eulerToQuat(F, a + E0, _qa), qb = eulerToQuat(F, b + E0, _qb), qc = eulerToQuat(F, c + E0, _qc), qd = eulerToQuat(F, d + E0, _qd);
    const side = (p, q) => { if (p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3] < 0) for (let k = 0; k < 4; k++) q[k] = -q[k]; };
    side(qb, qa); side(qb, qc); side(qc, qd);
    let l = 0; for (let k = 0; k < 4; k++) { _qo[k] = wa * qa[k] + wb * qb[k] + wc * qc[k] + wd * qd[k]; l += _qo[k] * _qo[k]; }
    l = Math.sqrt(l) || 1; for (let k = 0; k < 4; k++) _qo[k] /= l;
    _ref[0] = out[E0]; _ref[1] = out[E0 + 1]; _ref[2] = out[E0 + 2];
    quatToEuler(_qo, _ref, out, E0);
  }
  return out;
}
"""
if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == '--selftest': sys.exit(0 if selftest() else 1)
    src = sys.argv[1]; lines = []; order = None
    for k, (f, lp) in TAKES.items():
        b, order, M, _ = bake(load(os.path.join(src, f + '.fbx')), lp)
        lines.append("  %s: { fps: %d, n: %d, ch: %d, loop: %s, dur: %s, move: %s,\n    data: '%s' }," % (k, b['fps'], b['n'], b['ch'], 'true' if b['loop'] else 'false', b['dur'], b['move'], b['data']))
        print(k, b['n'], 'frames', b['dur'], 's', 'move', b['move'])
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'mocap.js')
    open(out, 'w').write(HEAD + 'export const MOCAP_ORDER = %s;\nexport const MOCAP = {\n' % json.dumps(order) + '\n'.join(lines) + '\n};\n' + TAIL)
    print('wrote', os.path.normpath(out))
