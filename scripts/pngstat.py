"""Mean brightness and dark-pixel count in the lower band of PNG screenshots (no deps)."""
import struct, sys, zlib

def load(path):
    d = open(path, 'rb').read()
    i = 8; idat = b''
    while i < len(d):
        L = struct.unpack('>I', d[i:i + 4])[0]; t = d[i + 4:i + 8]; c = d[i + 8:i + 8 + L]; i += 12 + L
        if t == b'IHDR': w, h, bd, ct = struct.unpack('>IIBB', c[:10])
        elif t == b'IDAT': idat += c
    raw = zlib.decompress(idat); bpp = 4 if ct == 6 else 3; st = w * bpp
    rows = []; prev = bytearray(st); p = 0
    for _ in range(h):
        f = raw[p]; p += 1; line = bytearray(raw[p:p + st]); p += st
        for x in range(st):
            a = line[x - bpp] if x >= bpp else 0; b = prev[x]; cc = prev[x - bpp] if x >= bpp else 0
            if f == 1: line[x] = (line[x] + a) & 255
            elif f == 2: line[x] = (line[x] + b) & 255
            elif f == 3: line[x] = (line[x] + ((a + b) >> 1)) & 255
            elif f == 4:
                pp = a + b - cc; pa = abs(pp - a); pb = abs(pp - b); pc = abs(pp - cc)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else (b if pb <= pc else cc))) & 255
        rows.append(line); prev = line
    return w, h, bpp, rows

for path in sys.argv[1:]:
    w, h, bpp, rows = load(path)
    s = n = dark = 0
    for y in range(int(h * 0.72), h):
        r = rows[y]
        for x in range(0, w, 2):
            v = r[x * bpp] + r[x * bpp + 1] + r[x * bpp + 2]; s += v; n += 1
            if v < 120: dark += 1
    print(path.split('/')[-1], 'mean', round(s / n / 3, 1), 'dark', dark)
