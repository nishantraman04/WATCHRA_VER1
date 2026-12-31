import json, numpy as np
from scipy import stats
rng = np.random.default_rng(7)
x = [3,1,4,1,5,9,2,6,5,3,5,8]; y = [2,7,1,8,2,8,1,8,2,8,4,5]
sp = stats.spearmanr(x, y)
ids=[]; rx=[]; ry=[]
for s in range(6):
    n = int(rng.integers(3,7)); b = rng.normal(0,5)
    xs = rng.normal(10,3,n); ys = b + 0.6*xs + rng.normal(0,1.5,n)
    ids += ['P%d'%s]*n; rx += xs.tolist(); ry += ys.tolist()
ids2=np.array(ids); xa=np.array(rx); ya=np.array(ry)
xc=xa.copy(); yc=ya.copy()
for s in set(ids):
    m = ids2==s; xc[m]-=xa[m].mean(); yc[m]-=ya[m].mean()
r = float((xc*yc).sum()/np.sqrt((xc**2).sum()*(yc**2).sum()))
df = len(ids)-len(set(ids))-1
p = float(2*stats.t.sf(abs(r*np.sqrt(df/(1-r*r))), df))
tp = [[t, d, float(2*stats.t.sf(abs(t), d))] for t, d in [(0.5,3),(2.0,10),(-2.5,45),(4.2,7),(0.01,1),(12.0,30),(1.96,1000)]]
json.dump(dict(x=x,y=y,sp_r=float(sp.statistic),sp_p=float(sp.pvalue),ids=ids,rx=rx,ry=ry,rm_r=r,rm_p=p,rm_df=df,tp=tp), open(__file__.replace('ref.py','ref.json'),'w'))
print('spearman', sp.statistic, sp.pvalue, 'rmcorr', r, p, df)
