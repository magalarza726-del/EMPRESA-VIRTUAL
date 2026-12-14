"""Expose actual fitted regression tree routes; verify sum against estimator.
Uses pinned sklearn internals for HGB; fails closed if representation changes.
"""
import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor,ExtraTreesRegressor,RandomForestRegressor

def trace_regressor(model,X,names):
    x=np.asarray(X).reshape(1,-1)
    if isinstance(model,HistGradientBoostingRegressor):
        trees=[];baseline=float(np.asarray(model._baseline_prediction).ravel()[0])
        for j,stage in enumerate(model._predictors):
            nodes=stage[0].nodes;i=0;route=[]
            while not nodes[i]["is_leaf"]:
                n=nodes[i];f=int(n["feature_idx"]);v=float(x[0,f]);cut=float(n["num_threshold"])
                if n["is_categorical"]:raise ValueError("Categorical tree trace unsupported")
                left=bool(n["missing_go_to_left"]) if np.isnan(v) else v<=cut
                route.append({"feature":names[f],"value":v,"threshold":cut,"left":left});i=int(n["left"] if left else n["right"])
            trees.append({"tree":j,"route":route,"leafContribution":float(nodes[i]["value"])})
        reconstructed=baseline+sum(t["leafContribution"] for t in trees);kind="hist_gradient_boosting"
    elif isinstance(model,(ExtraTreesRegressor,RandomForestRegressor)):
        trees=[];baseline=0.
        for j,est in enumerate(model.estimators_):
            t=est.tree_;i=0;route=[]
            while t.children_left[i]!=t.children_right[i]:
                f=int(t.feature[i]);v=float(x[0,f]);cut=float(t.threshold[i]);left=v<=cut
                route.append({"feature":names[f],"value":v,"threshold":cut,"left":left});i=int(t.children_left[i] if left else t.children_right[i])
            trees.append({"tree":j,"route":route,"leafContribution":float(t.value[i].ravel()[0])/len(model.estimators_)})
        reconstructed=sum(t["leafContribution"] for t in trees);kind="forest"
    elif hasattr(model,"coef_") and hasattr(model,"intercept_"):
        coef=np.asarray(model.coef_).ravel();baseline=float(np.asarray(model.intercept_).ravel()[0]);z=x.ravel()*coef
        trees=[{"feature":k,"contribution":float(v)} for k,v in zip(names,z) if v!=0];reconstructed=baseline+float(z.sum());kind="linear"
    else:raise ValueError("Unsupported regression estimator")
    predicted=float(model.predict(x)[0])
    if not np.isclose(reconstructed,predicted,atol=1e-6,rtol=1e-6):raise ValueError("Tree reconstruction mismatch")
    return {"kind":kind,"baseline":baseline,"prediction":predicted,"reconstructed":reconstructed,"components":trees}

def economic_trace(sel,g,spec,encoded,compact,scale):
    traces=[]
    if g=="base":
        for member in spec["members"]:
            m=sel.models[member];X=m["scaler"].transform(m["vectorizer"].transform([encoded]))
            t=trace_regressor(m["delta"],X,m["vectorizer"].feature_names_);traces.append({"member":member,**t})
        blend=spec["rule"]
    else:
        from projection import KEYS
        names=np.asarray(KEYS)[sel.model["mask"]].tolist();X=np.asarray(compact)[sel.model["mask"]]
        keys=["gradient_boosting","extra_trees"] if spec["baseKey"]=="committee" else [spec["baseKey"]]
        for member in keys:traces.append({"member":member,**trace_regressor(sel.model["models"][member]["value"],X,names)})
        blend={"kind":"mean","weights":[1/len(keys)]*len(keys)}
    return {"target":"normalized economic target = 1000 * delta USD / scale","scale":scale,"blend":blend,"members":traces,"featureUnits":"model-transformed values; see encoder and scaler"}
