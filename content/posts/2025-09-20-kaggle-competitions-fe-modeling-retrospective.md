---
title: "Kaggle·DACON 정형/시계열 경진대회 10선 회고: 문제 정의와 피처 엔지니어링"
date: 2025-09-20T10:00:00+09:00
weight: 1
description: "Predict Future Sales, Store Sales, Bike Sharing, Porto Seguro, Cat Encoding, Credit Card Fraud, Academic Success, Flood Prediction, Cactus, 감귤 착과량 대회별 문제 정의와 FE 전략 정리."
tags: ["Kaggle", "DACON", "Feature-Engineering", "EDA", "Time-Series", "Tabular-ML"]
series: ["Kaggle·DACON 경진대회 회고"]
math: true
---

`Kaggle_Machine-learning` 저장소에 축적된 10개 경진대회(Kaggle 및 DACON) 실험 노트북에서 도출한 **문제 정의, 데이터 누수/불균형 진단, 피처 엔지니어링(FE)** 핵심 회고를 정리한 문서다.

## 1. 10개 대회 문제 유형 및 핵심 전략 요약

| 대회 / 디렉터리 | 문제 유형 | 평가지표 | 주요 이슈 및 데이터 특성 | 핵심 피처 엔지니어링 / 전처리 전략 |
| :--- | :--- | :--- | :--- | :--- |
| **Predict Future Sales** | 시계열 수요 예측 | RMSE | 일별 293만 행(`sales_train`), 테스트 21.4만 쌍(상점×상품) | `item_price > 0` 클리닝, 월 단위(`date_block_num`) 집계 및 시차(Lag) 피처 구성 |
| **Store Sales** | 매장별 매출 시계열 예측 | RMSLE | 2016 에콰도르 지진 충격, `onpromotion` · `family` 구조 | 제품군별 연간 성장률 EDA, 지진 영향 품목 구분, Optuna 기반 트리/LSTM 비교 |
| **Bike Sharing Demand (`cycle`)** | 시간대별 대여량 회귀 | RMSLE | Train에만 존재하는 `casual`/`registered` 누수 컬럼 | 누수 컬럼 제거, `datetime` 시간/계절/근무일 피처 분해, 선형 vs 트리 vs LSTM 비교 |
| **Porto Seguro (`driver`)** | 보험 청구 확률 이진 분류 | Normalized Gini | 비식별 피처(`ind/reg/car/calc`), 결측값이 `-1`로 인코딩 | `-1`을 결측(`NaN`)으로 재인식, `cat` 원-핫 인코딩 + `mix_ind_count` 생성, CSR 희소행렬 결합 |
| **Categorical Encoding (`cat`)** | 범주형 이진 분류 | ROC AUC | 이진(`bin`), 명목(`nom`), 순서(`ord`) 혼재 고차원 희소 특성 | `ord_3~5` `OrdinalEncoder` + `MinMaxScaler`, `nom_*` 및 날짜 CSR 희소 행렬 인코딩 |
| **신용카드 사기 탐지 (`card`, DACON)** | 극불균형 이상치 탐지 | Macro F1 | V1~V28 익명 피처, 검증 사기 비율 `0.1055%` (28,462건 중 30건) | IQR 이상치 필터링 + Wilcoxon rank-sum + LightGBM(FRUFS) 변수 선택, PaCMAP + IsolationForest |
| **Academic Success (`Academic`)** | 3클래스 다중 분류 | Multi-logloss / Acc | 졸업·재학·중퇴 간 클래스 불균형 | 1·2학기 성적(`Curricular units`) 상관 시각화, StratifiedKFold + LightGBM Early Stopping |
| **Flood Prediction (`flood`)** | 홍수 확률 대규모 회귀 | $$R^2$$ | Train 111.8만 행 / Test 74.5만 행, 20개 환경 지표 | 통계/스케일 파생 피처, 다중 GBDT OOF + RidgeCV/Lasso 2단계 스태킹 vs MLP 비교 |
| **Aerial Cactus (`cactus`)** | 항공 이미지 이진 분류 | Accuracy / AUC | 32×32 선인장 이미지 17,500장 | 이미지 언집/병합 파이프라인 + VGG16/ResNet 전이학습(Val Accuracy `0.7620`) |
| **감귤 착과량 예측 (`감귤`, DACON)** | 농생명 정형 회귀 | NMAE | 수치형 피처 이상치 및 스케일 편차 | 타깃 상관 필터(`>0.9`), Optuna로 이상치 클리핑(`q=0.02`) + `MinMaxScaler` 파이프라인 탐색 |

---

## 2. 영역별 핵심 엔지니어링 인사이트

### 2.1 시계열 및 수요 예측 (`Predict Future Sales`, `Store Sales`, `cycle`)

- **집계 단위의 일치 (`Predict Future Sales`)**: 학습 데이터는 일별 거래(`2,935,849`행)이지만 테스트 제출은 `(shop_id, item_id)` 기준 월간 합계다. 음수/0 가격 이상치를 제거한 뒤 `date_block_num` 기준으로 월별 집계 테이블을 먼저 재구성하고, 검증셋(`989,412`행)을 시계열 흐름에 맞춰 분리해야 과적합을 피할 수 있다.
- **타깃 누수(Data Leakage) 차단 (`cycle`)**: Train 데이터에는 `casual`과 `registered` 컬럼이 포함되어 있고 두 값의 합이 타깃 `count`와 동일하지만, Test 데이터에는 해당 컬럼이 없다. 학습 전 테스트 스키마를 대조해 누수 피처를 즉시 제거하는 원칙이 필수적이다.
- **모델 계열 간 성능 격차 (`cycle`)**: 선형 계열(Linear, Ridge, Lasso)이 RMSLE `1.0205~1.0276`에 머무른 반면, 비선형 시간대 패턴을 포착한 DecisionTree는 `0.3758`, RandomForest는 `0.1127~0.1437`까지 오차를 줄였다.

### 2.2 비식별·범주형 피처 처리 (`driver`, `cat`)

- **숨겨진 결측값 탐지 (`driver`)**: 표면상 `NaN`이 없더라도 실제 결측을 `-1`로 채워 둔 경우(`ps_*`)를 EDA로 확인해 `-1`을 결측으로 변환하고, 결측 분포 패턴(`missingno`)을 분석한 뒤 `mix_ind_count` 같은 조합 피처를 추가했다. 또한 예측력이 없는 `ps_ind_10_bin~13_bin`, `ps_car_14` 등을 제거해 차원을 줄였다.
- **희소 행렬(CSR) 메모리 최적화 (`cat`, `driver`)**: `nom_0~nom_9`처럼 카디널리티가 높은 명목형 피처에 원-핫 인코딩을 적용하면 밀집 배열이 폭발한다. `scipy.sparse.hstack`과 CSR(Compressed Sparse Row) 형식을 유지한 채 수치 피처와 결합해 메모리 및 연산 시간을 절감했다.
- **피처 성격별 인코딩 분리 (`cat`)**: 이진(`bin_*`), 순서형(`ord_0~5` → `OrdinalEncoder` + `MinMaxScaler`), 명목형(`nom_*` + `day/month` → `OneHotEncoder`)으로 파이프라인을 이원화했다.

### 2.3 극심한 불균형 및 이상치 처리 (`card`, `감귤`)

- **통계 검정 + 트리 중요도 이중 변수 선별 (`card`)**: 비지도 이상치 탐지에서는 노이즈 변수가 조금만 섞여도 매니폴드 투영이 붕괴한다(1차 Macro F1 `0.9210` → 노이즈 변수 추가 2차 `0.6964`). Wilcoxon 순위 합 검정과 LightGBM 중요도를 결합해 핵심 변수만 남긴 것이 유효했다.
- **전처리 파이프라인 자체의 하이퍼파라미터화 (`감귤`)**: 모델 하이퍼파라미터뿐 아니라 이상치 클리핑 분위수(`q=0.02`)와 스케일러(`MinMaxScaler` vs `MaxAbsScaler` 등) 선택까지 `sklearn.pipeline.Pipeline`과 Optuna 탐색 대상으로 묶어 NMAE `0.0738~0.0758`의 안정적인 검증 점수를 확보했다.
