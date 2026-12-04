---
title: "Kaggle 스태킹(Stacking)·OOF 검증·하이퍼파라미터 최적화 실전 패턴 정리"
date: 2025-09-25T10:00:00+09:00
weight: 2
description: "StratifiedKFold/Multi-KFold OOF 예측 구조, Linear/RidgeCV 기반 2단계 스태킹과 Soft Voting, Bayesian Optimization 및 Optuna 튜닝 패턴 정리."
tags: ["Kaggle", "Stacking", "OOF", "Cross-Validation", "Optuna", "Bayesian-Optimization"]
series: ["Kaggle·DACON 경진대회 회고"]
---

`Kaggle_Machine-learning` 저장소의 여러 경진대회 코드에서 반복적으로 정립한 **교차 검증(OOF), 앙상블·스태킹(Stacking), 하이퍼파라미터 최적화** 템플릿과 실험 결과를 정리한 문서다.

## 1. OOF(Out-of-Fold) 기반 교차 검증 패턴

이진 분류 불균형 문제(`driver`, `Academic`)에서는 `StratifiedKFold`를 사용해 각 폴드의 양성 비율(예: `driver` 양성 비율 `3.64%`)을 유지하며 검증 예측(`oof_val_preds`)과 테스트 예측 평균(`oof_test_preds`)을 동시에 생성한다.

```python
import numpy as np
from sklearn.model_selection import StratifiedKFold

oof_val_preds = np.zeros(X.shape[0])
oof_test_preds = np.zeros(X_test.shape[0])

folds = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)

for idx, (train_idx, valid_idx) in enumerate(folds.split(X, y)):
    X_train, y_train = X[train_idx], y[train_idx]
    X_valid, y_valid = X[valid_idx], y[valid_idx]

    model.fit(X_train, y_train)
    oof_val_preds[valid_idx] = model.predict_proba(X_valid)[:, 1]
    oof_test_preds += model.predict_proba(X_test)[:, 1] / folds.n_splits
```

### Multi-KFold 변형 (`감귤` NMAE 실험)

단일 분할 시드의 분산을 줄이기 위해 `kfold_list = [4, 5, 6]`처럼 폴드 수 자체를 달리해 반복 학습·평균하는 Multi-KFold 패턴을 적용했다.

| 모델 (Feature Set 1 기준) | 4~6 Fold 평균 NMAE | 특징 |
| :--- | :---: | :--- |
| **XGBoost (`xgb_best_params`)** | **0.0739** | Optuna 튜닝 + Multi-KFold 조합 시 최저 오차 |
| **CatBoost** | 0.0744 | Early stopping `bestIteration=544`에서 안정적 수렴 |
| **LightGBM** | 0.0746 | 빠른 학습 속도와 유사한 NMAE 유지 |

---

## 2. 2단계 스태킹(Stacking) 및 블렌딩 전략

단일 모델 계열의 편향을 줄이기 위해 1차 모델들의 OOF 예측값을 새로운 입력 행렬로 묶어 2차 메타 모델(Meta-learner)을 학습한다.

### 2.1 이질적 모델 + `LinearRegression` 메타 모델 (`Predict Future Sales`)

`CatBoost`, `XGBoost`, `RandomForest` 등 성격이 다른 1차 모델들의 검증 예측을 열 방향으로 결합해 `LinearRegression`으로 가중 결합했다.

| 모델 | Train RMSE | Validation RMSE | 비고 |
| :--- | :---: | :---: | :--- |
| **CatBoost** | 0.6749 | 0.8102 | early stopping 25회 적용 |
| **XGBoost** | 0.6743 | 0.8290 | validation-1 기준 early stopping |
| **Random Forest (설정별)** | 0.7002 / 0.7347 | 0.7763 / 0.7755 | 배깅 기반 안정적 분산 감소 |
| **2단계 Linear Stacking** | **0.7665** | - | 1차 모델 예측 조합 |

### 2.2 6종 트리 OOF + 정칙화 선형 메타 모델 (`flood`)

대규모 회귀 데이터(111만 행)에서 `XGB`, `CatBoost`, `LightGBM`, `HistGradientBoosting`, `GradientBoosting`, `XGBRF` 6개 모델의 OOF 예측값을 파일로 캐싱해 재사용하고, 메타 모델로 비음수 제약 `Ridge(positive=True)`와 `RidgeCV`, `Lasso`, `LassoCV`를 비교했다.

```python
import numpy as np
import pandas as pd
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import Ridge, RidgeCV, Lasso, LassoCV
from sklearn.metrics import r2_score

_x = np.column_stack([
    xgb_oof_preds,
    cb_oof_preds,
    lgbm_oof_preds,
    hgb_oof_preds,
    gb_oof_preds,
    xgbrf_oof_preds,
])

_x = pd.DataFrame(StandardScaler().fit_transform(_x))

ridge_cv = RidgeCV().fit(_x, y)
print(f"RidgeCV R2: {r2_score(y, ridge_cv.predict(_x)):.6f} (alpha={ridge_cv.alpha_})")
```

- **메타 모델 성능**: `Ridge` (`0.379270`), `RidgeCV(alpha=10.0)` (`0.379291`), `Lasso` (`0.379291`), `LassoCV` (`0.379288`)로, 다중 트리 OOF 출력의 공선성을 `L2(RidgeCV)` 또는 `L1(Lasso)` 정칙화로 제어할 때 안정적인 블렌딩 가중치를 얻었다.
- 동일 데이터셋에서 `StackingRegressor(estimators=[lgb, xgb, cat], final_estimator=LGBMRegressor())`와 다층 퍼셉트론(MLP) 접근도 병행 비교했다.

### 2.3 Soft Voting (`driver`, `cat`)

회귀 스태킹 외에 이진 분류 대회에서는 `VotingClassifier(estimators=[('lgbm', lgbm), ('svm', SVC(probability=True)), ('xgb', xgb)], voting='soft')`를 적용해 확률 평균 기반의 일반화 성능을 확인했다.

---

## 3. 하이퍼파라미터 최적화 도구별 활용 기준

| 도구 | 적용 대회 | 적합한 탐색 상황 |
| :--- | :--- | :--- |
| **`GridSearchCV` / `RandomizedSearchCV`** | `cycle`, `cat` | 선형 모델(`alpha`, `C`), 좁은 트리 깊이 격자 탐색, 커스텀 스코어러(`make_scorer(rmsle, greater_is_better=False)`) 연동 |
| **`BayesianOptimization` (`bayes_opt`)** | `driver` | `num_leaves`, `lambda_l1`, `lambda_l2`, `feature_fraction`, `bagging_fraction` 등 연속형 LightGBM 공간에서 OOF Gini 최대화 |
| **`Optuna`** | `감귤`, `Store Sales` | 이상치 클리핑 분위수(`q`)·스케일러 같은 **전처리 단계와 모델 파라미터를 동시에 탐색**할 때 가장 유연함 |

---

## 4. 실전 체크리스트 요약

1. **평가지표 일치**: RMSE/RMSLE/NMAE/Normalized Gini/Multi-logloss 등 대회 공식 지표를 커스텀 평가 함수 및 Early Stopping 기준으로 직접 연결한다.
2. **메타 모델 과적합 방지**: 1차 모델의 in-fold 예측이 아닌 반드시 OOF 예측으로만 2차 메타 모델을 학습하며, 메타 모델은 단순 선형(`RidgeCV(positive=True)` 등)으로 복잡도를 낮춘다.
3. **OOF 캐싱 분리**: 대용량 데이터셋에서는 1차 모델별 OOF/Test 예측을 저장해 두어야 2차 블렌딩·메타 모델 실험을 빠르게 반복할 수 있다.
