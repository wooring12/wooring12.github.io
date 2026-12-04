---
title: "[ByteSizedJupyter] CV & 이상치 탐지: 컨투어/워터셰드, 결함 세그멘테이션, PaCMAP + Isolation Forest"
date: 2025-09-05T10:00:00+09:00
weight: 3
description: "차선 훼손 탐지용 컨투어·워터셰드·Snake 모델, 소규모 결함 데이터셋 회전 증강 U-Net, Autoencoder 및 PaCMAP+Isolation Forest 이상치 탐지 파이프라인 정리."
tags: ["Computer-Vision", "Watershed", "Active-Contour", "U-Net", "Anomaly-Detection", "PaCMAP", "Isolation-Forest"]
series: ["Computer Vision & 의료 영상 세그멘테이션"]
---

`ByteSizedJupyter`의 `CV`(차선 훼손, 표면 결함 세그멘테이션)와 `Opt,Unsupervised`(이상치 탐지) 디렉터리에서 정리한 주요 실험과 코드를 발췌한 문서다.

## 1. 차선 훼손 탐지: 컨투어, 워터셰드, 능동 윤곽선 (`CV/Lane_Damage`)

딥러닝 분류 전 단계에서 노면·차선 영역의 경계와 훼손 부위를 고전 영상처리 기법으로 분리·정량화한 실험이다.

- **전처리 강조**: 그레이스케일 정규화(`img_as_float`) 후 임계 구간(`>= 0.7` 강조, `< 0.4` 약화)을 조합해 배경 대비 차선 경계를 부각했다.
- **등고선 추출 (`find_contours`)**: `level=0.6` 등고선을 추출하고 가장 긴 윤곽선(`max(contours, key=len)`)을 초기 윤곽으로 선택했다.
- **워터셰드 세그멘테이션 (`watershed`)**: Otsu 이진화(`THRESH_BINARY_INV + THRESH_OTSU`) 후 유클리드 거리 변환(`cv2.distanceTransform`)의 `0.7 * max` 이상 영역을 마커로 삼아 겹친 영역을 분할했다.
- **능동 윤곽선 (`active_contour`, Snake)**: 길이 수축 에너지(`alpha=0.1`), 곡률 억제 에너지(`beta=1`), 경계 기울기 끌림(`gamma=0.001`)을 최소화해 차선 경계를 매끄럽게 수렴시켰다.

```python
import cv2
import numpy as np
from skimage.segmentation import watershed, active_contour

def watershed_segmentation(binary_image):
    dist_transform = cv2.distanceTransform(binary_image, cv2.DIST_L2, 5)
    _, markers = cv2.threshold(dist_transform, 0.7 * dist_transform.max(), 255, 0)
    markers = cv2.connectedComponents(markers.astype(np.uint8))[1]
    return watershed(-dist_transform, markers, mask=binary_image)

# 초기 등고선(longest_contour)을 입력으로 Snake 윤곽선 진화
snake = active_contour(image_smooth, longest_contour, alpha=0.1, beta=1, gamma=0.001)
```

---

## 2. 소규모 데이터셋 표면 결함 세그멘테이션 (`CV/segmentation_find_error`)

가죽 표면 결함(`256x256x3`) 전체 92장(Train 55 / Val 18 / Test 19)으로 구성된 극소량 데이터를 `90°, 180°, 270°` 회전 증강해 **Train 440장, Val 144장**으로 확장한 뒤 경량 U-Net(`Conv2D` 8채널 시작, `MaxPooling2D(4, 4)` 적용)을 학습했다.

- **학습 설정**: `Adam`, `binary_crossentropy`, 200 에포크, `batch_size=16`
- **실험 수치**:
  - Train Accuracy `0.9990` / Val Accuracy `0.9926` / Test Loss `0.0111` (Accuracy `0.9972`)
  - 단순 픽셀 정확도는 99%를 넘지만 결함 픽셀이 희소하므로 임계값 `0.5` 기준 **Validation Precision `0.829`, Recall `0.639`, F1 `0.721`**로 평가했다. 불균형 세그멘테이션에서는 Pixel Accuracy 대신 Precision/Recall/F1 또는 Dice 기준으로 성능을 판단해야 함을 확인했다.

---

## 3. 시계열 Autoencoder & PaCMAP + Isolation Forest 이상치 탐지 (`Opt,Unsupervised`)

### 3.1 시계열 Autoencoder 재구성 오차

21스텝 길이의 정상 파형 데이터만으로 인코더-디코더를 학습시켜 정상 데이터를 저차원 표현으로 압축·복원한 뒤, 검증 데이터(정상 + 이상 300건)의 재구성 오차 분포와 ROC 곡선을 비교해 임계값을 결정했다.

### 3.2 고차원 불균형 사기 거래 탐지 (PaCMAP + Isolation Forest)

검증셋 사기 비율이 **`0.001055`(28,462건 중 사기 30건)**인 극심한 불균형 데이터셋에서 단계적 변수 선택과 매니폴드 축소 결합 전략을 실험했다.

1. **1차 변수 필터링**: 검증셋 이상치의 중앙값이 IQR 정상 경계 내부에 위치하는 변수를 제거해 분별력 있는 후보군 추출.
2. **2차 변수 선택**: Wilcoxon rank-sum test(정상/사기 그룹 간 p-value 상위)와 `LGBMRegressor` 기반 `FRUFS` 특성 중요도 상위 변수의 합집합으로 핵심 변수 선정.
3. **비선형 축소 + 이상치 탐지**: 선정 변수에 `PaCMAP(MN_ratio=0.5, FP_ratio=2.0, num_iters=300)` 변환을 적용한 뒤 `IsolationForest(n_estimators=300)`로 앙상블 예측.

### 단계별 검증 결과 비교

| 단계 | 구성 | Validation Macro F1 | 사기 클래스(1) Precision | 사기 클래스(1) Recall | 사기 클래스(1) F1 |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **1차** | 핵심 변수 선택 + PaCMAP + Isolation Forest (3회 평균) | **0.9210** | **0.89** | **0.80** | **0.84** |
| **2차** | 분산 비율·범위 포함 변수 추가 확장 | 0.6964 | 0.39 | 0.40 | 0.39 |

분별력이 낮은 노이즈 변수를 2차 단계에서 무리하게 추가하자 PaCMAP 임베딩의 이상치 분리도가 급격히 무너지며 오탐(FP 3 → 19)과 미탐(FN 6 → 18)이 동시에 증가했다. 이후 3차 단계에서는 `KernelPCA(kernel='rbf')`와 PaCMAP 재판별로 가짜 이상치(False Positive)를 걸러내는 후처리 전략을 실험했다.
