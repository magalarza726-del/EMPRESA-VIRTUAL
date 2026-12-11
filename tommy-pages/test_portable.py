"""Native parity of portable estimator types before Pages deployment."""
import numpy as np
from export_models import estimator
from portable import predict
from sklearn.ensemble import ExtraTreesClassifier,ExtraTreesRegressor,HistGradientBoostingClassifier,HistGradientBoostingRegressor,RandomForestClassifier
from sklearn.linear_model import Ridge,LogisticRegression
from sklearn.dummy import DummyClassifier
rng=np.random.default_rng(42);X=rng.normal(size=(300,12)).astype(np.float32);y=X[:,0]*X[:,1]+X[:,2];c=(y>0).astype(int)
for m in (ExtraTreesClassifier(n_estimators=8,max_depth=5,random_state=42),HistGradientBoostingClassifier(max_iter=12,random_state=42),RandomForestClassifier(n_estimators=8,random_state=42),LogisticRegression(),DummyClassifier()):
    m.fit(X,c);np.testing.assert_allclose(predict(estimator(m,True),X),m.predict_proba(X)[:,1],rtol=2e-5,atol=2e-7)
for m in (ExtraTreesRegressor(n_estimators=8,max_depth=5,random_state=42),HistGradientBoostingRegressor(max_iter=12,random_state=42),Ridge()):
    m.fit(X,y);np.testing.assert_allclose(predict(estimator(m),X),m.predict(X),rtol=2e-5,atol=2e-7)
print("TOMMY_PORTABLE_ESTIMATORS_OK")
