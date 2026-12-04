---
title: "BraTS MRI 뇌종양 세그멘테이션: 데이터 EDA, 전처리 비교와 U-Net 계열 모델 실험"
date: 2025-06-20T10:00:00+09:00
weight: 1
description: "BraTS 멀티모달 4채널 MRI 데이터 분석, 클래스 불균형 대응 손실 함수, 5가지 전처리 실험 및 U-Net 변형 모델 30여 종의 성능 비교 정리."
tags: ["BraTS", "Medical-AI", "Semantic-Segmentation", "U-Net", "Attention-UNet", "Dice-Loss"]
series: ["Computer Vision & 의료 영상 세그멘테이션"]
---

`brain_tumor_segmentation` 저장소에 기록된 BraTS(Brain Tumor Segmentation) MRI 뇌종양 다중 클래스 세그멘테이션 실험을 발췌 정리한 문서다. 종양 경계(boundary) 인식 저하와 심한 클래스 불균형 문제를 해결하기 위해 전처리, 손실 함수, 모델 구조를 체계적으로 변형하며 비교했다.

## 1. 연구 환경 및 데이터셋 구조

- **실험 환경**: NVIDIA A100, CUDA 12.2, Ubuntu 22.04.1 LTS, Python 3.8.14, TensorFlow 2.13.0
- **데이터 구성**: 240×240 해상도의 4채널 MRI 슬라이스(총 6,510장: Train 3,906 / Val 1,302 / Test 1,302)

### 4개 MRI 모달리티 채널

| 채널 | 모달리티 | 영상 특성 및 역할 |
| :--- | :--- | :--- |
| 0 | **T1** | 뇌의 해부학적 구조를 고해상도로 표현 (CSF 어둡게 표시) |
| 1 | **T1ce** | 조영제 주입 후 촬영된 T1, 종양 경계와 활성 부위 강조 |
| 2 | **T2** | 수분 함량 반영, 병변 및 주변 부종 영역 파악에 유용 (CSF 밝게 표시) |
| 3 | **FLAIR** | T2 기반에서 CSF 신호를 억제해 병변과 부종을 선명하게 분리 |

### 세그멘테이션 레이블 (4 클래스)

원본 BraTS 레이블 `4`를 연속 인덱스 `3`으로 재매핑(`np.where(labels == 4, 3, labels)`)하여 4개 클래스를 예측했다.

- `0`: 배경(Background)
- `1`: 전체 종양(Whole Tumor)
- `2`: 핵심 종양(Tumor Core)
- `3`: 조영 증강 종양(Enhancing Tumor)

---

## 2. EDA: 극심한 클래스 불균형과 슬라이스 편차

전체 6,510개 슬라이스(`6510 × 240 × 240`) 기준 레이블별 픽셀 수와 미포함 슬라이스 수를 집계한 결과는 다음과 같다.

| 레이블 | 전체 픽셀 수 | 미포함 이미지 수 (총 6,510장 중) | 관찰 사항 |
| :--- | ---: | ---: | :--- |
| `0` (배경) | 367,211,293 | 0 | 전체 픽셀의 압도적 비중 차지 |
| `1` (Whole Tumor) | 1,140,885 | 2,850 | 약 43.8% 슬라이스에서 미존재 |
| `2` (Tumor Core) | 5,163,680 | 60 | 대부분 슬라이스에 포함되며 1,000px 이상 다수 |
| `3` (Enhancing) | 1,460,142 | 2,617 | 약 40.2% 슬라이스에서 미존재 |

3차원 뇌 볼륨을 2D 슬라이스로 자를 때 상·하단 가장자리 슬라이스에는 종양이 거의 없거나 매우 작아 학습에 노이즈로 작용할 수 있다. 이를 완화하기 위해 `ImageProcessor`로 종양 픽셀이 `threshold` 이상인 중심부 슬라이스만 선별하는 실험도 병행했다.

---

## 3. 손실 함수 및 평가 지표 설계

다중 클래스 불균형을 반영하기 위해 `Dice Loss`와 `Binary Cross Entropy`를 결합하고, 가중치 조절 버전 및 `Focal Loss`를 별도 구현했다(`loss.py`).

```python
from tensorflow.keras.losses import binary_crossentropy
from tensorflow.keras import backend as K
import tensorflow as tf

def dice_loss(y_true, y_pred):
    smooth = 1e-6
    y_true_f = K.flatten(y_true)
    y_pred_f = K.flatten(y_pred)
    intersection = y_true_f * y_pred_f
    score = (2. * K.sum(intersection) + smooth) / (K.sum(y_true_f) + K.sum(y_pred_f) + smooth)
    return 1. - score

def bce_dice_loss(y_true, y_pred):
    return binary_crossentropy(y_true, y_pred) + dice_loss(y_true, y_pred)

def alphabcedice(y_true, y_pred, alpha=0.2):
    return alpha * binary_crossentropy(y_true, y_pred) + (1 - alpha) * dice_loss(y_true, y_pred)
```

평가 지표(`metrix.py`)는 혼동 행렬(Confusion Matrix) 기반으로 클래스별 `Sensitivity(Recall)`, `Specificity`, `F1 Score`, `Precision`을 산출해 평균을 비교했으며, 특히 종양 미검출 위험을 줄이기 위해 **Recall**을 핵심 지표로 채택했다.

---

## 4. 전처리 비교 실험 (5가지 변형)

기본 U-Net 예측 결과에서 **종양 테두리(경계)가 뭉개지거나 누락되는 문제**가 공통적으로 관찰됐다. 이를 개선하기 위해 5가지 데이터 변형을 시험했다.

1. **Cropped**: 배경 픽셀 비율을 줄이기 위해 뇌 영역 중심으로 크롭. (결과: 문맥 정보 손실 및 스케일 변화로 성능 하락, Recall `0.7519`)
2. **Gaussian Blur**: 노이즈 완화를 위해 가우시안 블러 적용.
3. **Edge Map / Edge Synthesis**: 학습 마스크에서 경계선(Edge)을 추출해 원본 MRI 채널과 합성(5채널 입력 또는 Edge 강화 전이학습 / EGB U-Net).
4. **Autoencoder Generation**: 오토인코더를 학습시켜 종양 마스크가 반영된 합성 영상을 생성·입력.
5. **Clustering (K-Means, K=5)**: 각 영상의 중심 클러스터가 종양 마스크에 대응한다는 가설 하에 5개 군집으로 분할한 전처리 입력 생성.

---

## 5. 모델 변형 및 실험 결과 비교

베이스라인 U-Net 외에도 **Attention U-Net**, **Res-U-Net++(SE 블록 + ASPP 포함)**, **U-Net 3++**, **Bridge(병목 최심부) 제거(Nobridge)**, **Dilation Rate(Atrous Conv)**, **3-Conv Block**, **Dropout**, **옵티마이저(Adam vs Adagrad)** 조합을 비교했다.

### 주요 실험 결과 요약

| 모델 구성 | 백본 | 데이터셋 | 파라미터 수 | 옵티마이저 | 손실 함수 | Recall | F1 Score | Precision | Specificity |
| :--- | :--- | :--- | ---: | :--- | :--- | :---: | :---: | :---: | :---: |
| **Attention U-Net / Bce_Dice_Loss** | Attention U-Net | Original | 31.87M | Adam | Bce_Dice_Loss | **0.9290** | **0.9300** | 0.9311 | 0.9890 |
| **3++ Unet Nobridge Ell-Loss** | U-Net 3++ | Original | 8.91M | Adam | Ell_Loss (0.2) | 0.9281 | 0.9297 | 0.9314 | 0.9886 |
| **Attention U-Net (Base)** | Attention U-Net | Original | 32.45M | Adam | Bce_Dice_Loss | 0.9264 | 0.9289 | 0.9314 | 0.9884 |
| **3++_Nobridge-Dropout-E3** | U-Net 3++ | Original | 8.91M | Adam | Bce_Dice_Loss | 0.9219 | 0.9289 | 0.9362 | 0.9845 |
| **3Conv Block U-Net (5ch Nobridge)** | U-Net | 5-channel | 12.05M | Adam | Bce_Dice_Loss | 0.9264 | 0.9286 | 0.9312 | 0.9888 |
| **Unet_Dilation_Rate** | U-Net | Original | 31.38M | Adam | Bce_Dice_Loss | 0.9269 | 0.9262 | 0.9257 | 0.9886 |
| **U-Net (3++)** | U-Net 3++ | Original | 26.99M | Adam | Bce_Dice_Loss | 0.9243 | 0.9234 | 0.9224 | 0.9861 |
| **U-Net Nobridge** | U-Net | Original | 15.83M | Adam | Bce_Dice_Loss | 0.9242 | 0.9233 | 0.9225 | 0.9889 |
| **Res-U-Net++ Nobridge** | Res-U-Net++ | Original | 4.09M | Adam | Bce_Dice_Loss | 0.9125 | 0.9228 | 0.9336 | 0.9851 |
| **U-Net Baseline** | U-Net | Original | 31.03M | Adam | Bce_Dice_Loss | 0.9143 | 0.9200 | 0.9249 | 0.9842 |
| **EGB U-Net** | U-Net | Edgyed | 33.40M | Adam | Bce_Dice_Loss | 0.9143 | 0.9200 | 0.9249 | 0.9842 |
| **Cropped 4ch U-Net Nobridge** | U-Net | Cropped | 15.83M | Adam | Bce_Dice_Loss | 0.7519 | 0.7874 | 0.8321 | 0.9457 |
| **Unet_Nobridge_Dropout (Adagrad)** | U-Net | Original | 15.83M | Adagrad | Bce_Dice_Loss | 0.6567 | 0.6572 | 0.7663 | 0.9511 |

---

## 6. 실험 결론 및 인사이트

1. **Attention 메커니즘과 다중 스케일 결합 효과**: `Attention U-Net + Bce_Dice_Loss`가 F1 `0.9300`, Recall `0.9290`으로 가장 균형 잡힌 최고 성능을 달성했다. `U-Net 3++ Nobridge` 역시 파라미터 수를 8.91M(기존 31M 대비 약 28%)으로 줄이면서도 F1 `0.9297`에 도달해 경량화와 성능의 균형점을 보여줬다.
2. **Nobridge(최심부 축소)의 효율성**: 파라미터를 절반 이하로 줄여도(31.03M → 15.83M) 오히려 Recall/F1이 소폭 상승(`0.9200 → 0.9233`)했다. 240×240 2D 슬라이스 규모에서는 과도한 깊이의 병목 계층이 과적합과 메모리 낭비를 유발함을 시사한다.
3. **5채널 Edge 정보 결합**: FLAIR/T1 등 4채널에 경계 강조 채널을 추가한 5채널 3Conv U-Net Nobridge(12.05M)가 F1 `0.9286`을 기록하며 경계 인식 보완 가능성을 보였다.
4. **옵티마이저와 손실 함수 민감도**: 동일 구조에서 `Adam` 대신 `Adagrad`를 사용하거나 과도한 배경 크롭을 적용했을 때 수렴이 크게 저하되었다(Recall `0.60~0.75` 구간).
