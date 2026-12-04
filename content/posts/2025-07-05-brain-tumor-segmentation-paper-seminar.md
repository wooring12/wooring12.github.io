---
title: "뇌종양 MRI Semantic Segmentation 주요 논문 5편 리뷰 및 실험 인사이트"
date: 2025-07-05T10:00:00+09:00
weight: 2
description: "MRI 뇌종양 세그멘테이션 서베이 및 경계 강화(EU-Net, Edge U-Net)·동적 가중치 손실(FU-net)·GAN 합성 증강(Pix2PixNIfTI) 논문 5편 핵심 요약과 실험 적용 인사이트."
tags: ["Paper-Review", "Medical-AI", "Edge-UNet", "FU-net", "Pix2PixNIfTI", "Segmentation"]
series: ["Computer Vision & 의료 영상 세그멘테이션"]
---

`Paper-and-experiment-seminar` 저장소에서 정리한 뇌종양 MRI 시맨틱 세그멘테이션 핵심 논문 5편의 요약과, 실제 BraTS 실험 파이프라인 설계에 반영한 인사이트를 정리한 글이다.

## 1. 논문 5편 핵심 요약

| 논문 | 주요 아키텍처 / 방법 | 해결하려는 문제 | 핵심 메커니즘 |
| :--- | :--- | :--- | :--- |
| **Edge-Boosted U-Net (EU-Net)** | 2D 의료 영상 분할용 U-Net 변형 | 종양·병변 경계선의 흐릿한 분할 | 엣지(Edge) 정보와 다중 레벨 특징(Multi-level features)을 결합해 경계 선명도 향상 |
| **A Survey of Methods for Brain Tumor Segmentation-Based MRI Images** (JCDE 2023) | 전통 영상처리, 클러스터링, 딥러닝 종합 서베이 | MRI 뇌종양 분할 연구 전반의 방법론 비교 | 임계값·클러스터링(K-means 등)부터 CNN·U-Net 계열 딥러닝 모델까지의 장단점 체계적 비교 |
| **FU-net: Multi-class Image Segmentation Using Feedback Weighted U-net** | BRU-net 기반 피드백 가중 U-Net | 다중 클래스 분할 시 오분류·소수 클래스 학습 부족 | 학습 중 정확도가 낮은 픽셀에 더 높은 가중치를 동적으로 부여하는 Cross-Entropy 손실 설계 |
| **Using a GAN to Generate Synthetic MRI Images for Multi-Class Segmentation** (Frontiers in Radiology 2023) | Pix2PixNIfTI + DeepMedic | 의료 MRI 학습 데이터 부족 및 클래스 불균형 | 3D NIfTI 기반 Pix2Pix GAN으로 합성 MRI 생성·증강 후 DeepMedic으로 분할 및 Ablation 검증 |
| **Edge U-Net: Brain Tumor Segmentation Using MRI with Boundary Information** (ESWA 2022) | Boundary 결합 Deep U-Net | 뇌종양 위치 국소화(Localization) 및 경계 오차 | 경계 관련 MRI 특징을 핵심 MRI 표현과 직접 결합해 종양 경계 정밀도 향상 |

---

## 2. 논문별 세부 분석

### 2.1 경계(Boundary) 정보를 활용한 아키텍처: EU-Net & Edge U-Net

의료 영상에서 전체 종양 영역의 중심부를 맞추는 것보다 **정상 조직과 종양 조직이 맞닿는 경계 픽셀을 정확히 가르는 것**이 임상적으로 훨씬 어렵고 중요하다.
- **EU-Net**은 U-Net 인코더의 저수준 엣지 특징과 고수준 의미 특징을 결합해 2D 의료 영상에서 얇은 경계 누락을 줄인다.
- **Edge U-Net**은 뇌 MRI 본래의 영상 정보와 별도 추출된 경계 정보를 디코더 복원 경로에 함께 통합해 종양 위치 국소화 정확도를 높인다.

### 2.2 클래스 불균형 및 오분류 픽셀 집중: FU-net

BraTS 데이터에서 전체 픽셀의 98% 이상은 배경(Label 0)이며, Whole Tumor(1)나 Enhancing Tumor(3)는 극소수에 불과하다. **FU-net**은 정적인 클래스 가중치 대신 네트워크의 피드백(낮은 정확도를 보이는 픽셀 분포)을 반영해 Cross-Entropy 손실의 픽셀별 가중치를 동적으로 재조정한다.

### 2.3 전통 기법과 딥러닝의 맥락: MRI 세그멘테이션 서베이

**JCDE 2023 서베이 논문**은 가우시안 필터링, 클러스터링 기반 전처리 같은 고전 영상처리 기법이 딥러닝의 입력 정제나 초기 ROI 탐색에 여전히 어떤 역할을 하는지, 그리고 2D/3D CNN과 U-Net 변형들이 연산량·성능 면에서 어떤 트레이드오프를 가지는지 조망한다.

### 2.4 합성 데이터를 통한 증강: Pix2PixNIfTI + DeepMedic

개인정보 보호와 라벨링 비용 때문에 규모를 키우기 어려운 의료 데이터셋의 한계를 극복하기 위해 **Pix2PixNIfTI** 기반 조건부 GAN으로 다중 모달 합성 MRI를 생성한다. 이후 의료 영상 특화 다중 경로 네트워크인 DeepMedic에 투입하고 Ablation Study를 통해 합성 데이터 증강의 실질적 기여도를 검증했다.

---

## 3. BraTS 세그멘테이션 실험으로의 연결

세미나 논문 5편에서 도출한 핵심 방향은 실제 BraTS MRI 실험 설계에 그대로 반영됐다.

1. **경계 강화(Edge Synthesis & EGB U-Net)**: EU-Net·Edge U-Net의 아이디어에서 착안해 마스크 경계 맵을 추출·합성한 5채널 입력 데이터셋과 Edge 강화 U-Net 실험을 진행했고, `3Conv Block 5-channel Nobridge` 구성에서 F1 `0.9286`을 달성해 경계 정보 주입 효과를 확인했다.
2. **동적/가중 손실 함수**: FU-net의 문제의식을 `bce_dice_loss`, `Weighted Categorical Crossentropy`, `Focal Loss`, `Ell-Loss` 비교 실험으로 구체화했다. 특히 경량 U-Net 3++에 `Ell-Loss (0.2)`를 조합했을 때 F1 `0.9297`까지 성능을 끌어올렸다.
3. **고전 전처리와 생성형 증강 탐색**: 서베이 논문과 GAN 증강 논문을 바탕으로 K-Means(K=5) 클러스터링 전처리, 가우시안 블러, Autoencoder 기반 영상 생성, Elastic Deformation GAN(`Generative_model`) 실험으로 확장했다.

---

## 4. 참고 논문

- [Edge-Boosted U-Net for 2D Medical Image Segmentation (IEEE)](https://ieeexplore.ieee.org/document/8906008)
- [A Survey of Methods for Brain Tumor Segmentation-Based MRI Images (JCDE)](https://academic.oup.com/jcde/article/10/1/266/6958803)
- [FU-net: Multi-class Image Segmentation Using Feedback Weighted U-net (arXiv:2004.13470)](https://arxiv.org/abs/2004.13470)
- [Using a Generative Adversarial Network to Generate Synthetic MRI Images for Multi-Class Automatic Segmentation of Brain Tumors (Frontiers in Radiology)](https://www.frontiersin.org/journals/radiology/articles/10.3389/fradi.2023.1336902/full)
- [Edge U-Net: Brain Tumor Segmentation Using MRI Based on Deep U-Net Model with Boundary Information (ScienceDirect)](https://www.sciencedirect.com/science/article/pii/S0957417422018516)
