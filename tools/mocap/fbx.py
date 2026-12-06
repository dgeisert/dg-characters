import struct, zlib, sys
def parse(path):
    d = open(path,'rb').read(); ver = struct.unpack_from('<I', d, 23)[0]; big = ver >= 7500
    def prop(o):
        t = chr(d[o]); o += 1
        sc = {'Y':('<h',2),'C':('<?',1),'I':('<i',4),'F':('<f',4),'D':('<d',8),'L':('<q',8)}
        if t in sc: f,n = sc[t]; return struct.unpack_from(f,d,o)[0], o+n
        if t in 'fdlib':
            ln, enc, cl = struct.unpack_from('<III', d, o); o += 12; raw = d[o:o+cl]; o += cl
            if enc: raw = zlib.decompress(raw)
            fm = {'f':'f','d':'d','l':'q','i':'i','b':'?'}[t]; sz = struct.calcsize(fm)
            return list(struct.unpack('<%d%s'%(len(raw)//sz, fm), raw)), o
        if t in 'SR':
            ln = struct.unpack_from('<I', d, o)[0]; o += 4; s = d[o:o+ln]; o += ln
            return (s.decode('utf8','replace') if t=='S' else s), o
        raise ValueError(t)
    def node(o):
        if big: end, np_, pl = struct.unpack_from('<QQQ', d, o); o += 24
        else: end, np_, pl = struct.unpack_from('<III', d, o); o += 12
        nl = d[o]; o += 1; name = d[o:o+nl].decode(); o += nl
        if end == 0: return None, o
        ps = []
        for _ in range(np_): v, o = prop(o); ps.append(v)
        ch = []; nul = 25 if big else 13
        while o < end - nul or (o < end and end - o > nul):
            c, o = node(o)
            if c is None: break
            ch.append(c)
        return {'name':name,'props':ps,'ch':ch}, end
    o = 27; top = []
    while o < len(d):
        n, o = node(o)
        if n is None: break
        top.append(n)
    return top
def find(n, name): return [c for c in n['ch'] if c['name']==name]
