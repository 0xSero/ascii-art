# SDF/MOL (V2000) -> atoms/bonds JSON for the engine's figure.mol3d: centred, PCA-aligned so the
# longest axis is vertical (the turn axis), the middle axis faces the viewer at turn 0.
# usage: sdf_to_mol3d.py IN.sdf OUT.json
# 3D coordinates e.g. from https://cactus.nci.nih.gov/chemical/structure/<name>/file?format=sdf&get3d=true
import json, sys
import numpy as np
L = open(sys.argv[1]).read().splitlines()
na, nb = int(L[3][:3]), int(L[3][3:6])
at = [(float(l[:10]), float(l[10:20]), float(l[20:30]), l[31:34].strip()) for l in L[4:4 + na]]
bd = [(int(l[:3]) - 1, int(l[3:6]) - 1) for l in L[4 + na:4 + na + nb]]
X = np.array([a[:3] for a in at]); X -= X.mean(0)
w, v = np.linalg.eigh(np.cov(X.T)); v = v[:, ::-1]          # columns: longest, middle, shortest
Y = X @ v; Y = Y[:, [1, 0, 2]]; Y[:, 1] *= -1                   # x = middle, y = longest (canvas down), z = shortest
json.dump({'atoms': [[round(float(p), 3) for p in Y[i]] + [at[i][3]] for i in range(na)], 'bonds': bd}, open(sys.argv[2], 'w'))
print(na, 'atoms', nb, 'bonds; extent (A)', Y.min(0).round(2), Y.max(0).round(2))
for el in sorted({a[3] for a in at} - {'C', 'H'}): print(el, 'atom indices', [i for i, a in enumerate(at) if a[3] == el])
