---
title: "생성 모델 실험 정리: Elastic Deformation GAN, CVAE/abReLU VAE, VGAE"
date: 2025-07-20T10:00:00+09:00
weight: 4
description: "탄성 변형(Elastic Deformation) 증강과 DCGAN 합성 실험, Convolutional VAE·abReLU 복원 실험, Cora 그래프 기반 Variational Graph Auto-Encoder(VGAE) 및 디버깅 회고."
tags: ["GAN", "Elastic-Deformation", "VAE", "abReLU", "VGAE", "DDPM", "Generative-AI"]
series: ["Deep Learning & PyTorch 실험 기록"]
math: true
---

`Generative_model` 저장소에서 수행한 4가지 생성 모델 실험(Elastic Deformation + GAN, Convolutional VAE, MaskedMNIST `abReLU` VAE, Cora Graph Auto-Encoder 및 DDPM CIFAR-10 기록)의 핵심 코드와 트릭, 그리고 실험 과정에서 발견한 함정을 정리한 문서다.

## 1. Elastic Deformation 데이터 증강 + DCGAN (MNIST)

소수 데이터 환경에서 형태 다양성을 확보하기 위해 가우시안 필터 기반 변위 필드를 생성하는 **Elastic Deformation**을 적용했다. `scipy.ndimage.gaussian_filter`로 무작위 변위 $$dx, dy$$를 부드럽게 만든 뒤 `map_coordinates`로 픽셀을 보간 재배치한다.

```python
import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates

def elastic_deformation(image, alpha, sigma):
    random_state = np.random.RandomState(None)
    shape = image.shape

    dx = gaussian_filter((random_state.rand(*shape) * 2 - 1), sigma, mode="constant", cval=0) * alpha
    dy = gaussian_filter((random_state.rand(*shape) * 2 - 1), sigma, mode="constant", cval=0) * alpha

    x, y = np.meshgrid(np.arange(shape[1]), np.arange(shape[0]))
    indices = np.reshape(y + dy, (-1, 1)), np.reshape(x + dx, (-1, 1))

    distorted_image = map_coordinates(image.reshape(shape), indices, order=1, mode="reflect")
    return distorted_image.reshape(shape)
```

### GAN 생성 및 평가 트릭 점검

- `alpha=[40, 50, 60, 70]` 조합을 3회 반복 적용해 증강 이미지를 만들고, Transposed Convolution(`7x7 → 14x14 → 28x28`, LeakyReLU 0.2) 기반 DCGAN을 100 에포크 학습해 5,000장의 추가 샘플을 생성(총 48,000장 구성)했다.
- **실험 실패 원인 분석**: 분류기 평가에서 `Train Accuracy 0.9992` 대비 `Test Accuracy 0.0892`로 급락했다. 원인은 두 가지다.
  1. **비조건부 GAN 라벨링 오류**: 클래스 조건 없는(Unconditional) GAN이 생성한 5,000장에 대해 일괄적으로 `np.ones(num_generated_images)`(모두 클래스 1)를 부여해 레이블 분포가 왜곡됐다.
  2. **스케일 불일치**: 생성기 출력은 `sigmoid`(`[0, 1]`) 범위였으나 평가 단계에서 `test_images / 255.0`과 기존 저장 배열의 정규화 기준이 어긋났다. 생성 데이터를 분류기 증강에 쓰려면 Conditional GAN(cGAN)으로 클래스 조건을 명시하고 입출력 스케일을 통일해야 한다.

---

## 2. Convolutional VAE (CVAE)와 재매개변수화 트릭

MNIST 이미지를 이진화(`> 0.5`)해 베르누이 분포로 모델링하고, 근사 사후 분포 $$q(z|x)$$의 평균 $$\mu$$와 로그 분산 $$\log \sigma^2$$로부터 잠재 벡터 $$z$$를 샘플링한다. 역전파가 확률 노드를 통과하지 못하는 문제를 피하기 위해 **재매개변수화 트릭(Reparameterization Trick)**을 사용한다.

$$z = \mu + \sigma \odot \epsilon, \qquad \epsilon \sim \mathcal{N}(0, I)$$

목적 함수는 ELBO(Evidence Lower Bound) 최대화(음의 ELBO 최소화)로 구현한다.

$$\log p(x) \ge \text{ELBO} = \mathbb{E}_{q(z|x)}\left[\log p(x|z) + \log p(z) - \log q(z|x)\right]$$

```python
def log_normal_pdf(sample, mean, logvar, raxis=1):
    log2pi = tf.math.log(2. * np.pi)
    return tf.reduce_sum(
        -0.5 * ((sample - mean) ** 2. * tf.exp(-logvar) + logvar + log2pi),
        axis=raxis,
    )

def compute_loss(model, x):
    mean, logvar = model.encode(x)
    z = model.reparameterize(mean, logvar)
    x_logit = model.decode(z)
    cross_ent = tf.nn.sigmoid_cross_entropy_with_logits(logits=x_logit, labels=x)
    logpx_z = -tf.reduce_sum(cross_ent, axis=[1, 2, 3])
    logpz = log_normal_pdf(z, 0., 0.)
    logqz_x = log_normal_pdf(z, mean, logvar)
    return -tf.reduce_mean(logpx_z + logpz - logqz_x)
```

2차원 잠재 공간(`latent_dim=2`)으로 100 에포크 학습 시 **Test Set ELBO `-149.01`**에 수렴했으며, 표준정규분포 분위수 그리드(`norm.quantile`)를 따라 20×20 잠재 매니폴드에서 숫자 간 연속 모핑을 확인했다.

---

## 3. MaskedMNIST 인페인팅과 `abReLU` VAE 구현 체크

마스킹된 MNIST(`num_masks=7, mask_size=10` 사각형 패치를 0으로 가림)를 원본 이미지로 복원하는 Denoising/Inpainting VAE를 PyTorch로 구현하고, 은닉층 활성화를 `abReLU`로 교체하는 실험을 수행했다.

```python
import torch
import torch.nn as nn

class abReLU(nn.Module):
    def __init__(self, init_a=7.0, init_b=0.0):
        super().__init__()
        self.a = nn.Parameter(torch.tensor(init_a, dtype=torch.float32))
        self.b = nn.Parameter(torch.tensor(init_b, dtype=torch.float32))

    def forward(self, x):
        return torch.where(x >= self.b, self.a * (x - self.b), torch.zeros_like(x))
```

- 기본 `ReLU` VAE는 100 에포크 동안 손실이 `26,285.86 → ~21,700`대로 정상 감소했다.
- `abReLU` 버전(`VAE2`) 구현에서는 임계 조건을 `x >= self.b`로 개선해 연속성을 확보했으나, 학습 루프에서 `optimizer = optim.Adam(model.parameters())`로 이전 `VAE` 인스턴스의 파라미터를 잘못 바인딩해 손실이 `~98,945`에서 정체됐다. 변형 모델 비교 실험 시 옵티마이저가 실제 `model2.parameters()`를 참조하는지 단위 검증하는 체크리스트가 필수다.

---

## 4. Variational Graph Auto-Encoder (VGAE, Cora) & DDPM 기록

Cora 인용 네트워크(2,708개 노드)에서 인접 행렬 $$A$$와 L2 정규화된 노드 특징 행렬 $$X$$를 입력받아 그래프 구조를 복원하는 Graph Autoencoder를 구성했다.

### 대칭 정규화 라플라시안 전처리

$$L = D^{-1/2} A D^{-1/2}$$

인코더는 그래프 합성곱 근사 $$L X$$를 받아 32차원 은닉층과 16차원 잠재 벡터 $$Z$$를 출력하고, 디코더는 내적 $$\hat{A} = Z Z^T$$으로 엣지 연결 확률(MSE 손실, 200 에포크, Full-batch)을 학습한다. 추출된 16차원 임베딩 `(2708, 16)`은 `SpectralEmbedding(n_components=128)`과 `t-SNE`를 거쳐 인용 링크와 함께 2D 군집으로 시각화했다.

```python
class GraphAutoencoder(tf.keras.Model):
    def __init__(self, input_dim, hidden_dim, latent_dim):
        super().__init__()
        self.encoder = tf.keras.layers.Dense(hidden_dim, activation="relu")
        self.latent = tf.keras.layers.Dense(latent_dim, activation="linear")

    def call(self, inputs):
        X, L = inputs
        LX = tf.matmul(L, X)
        H = self.encoder(LX)
        Z = self.latent(H)
        return tf.matmul(Z, Z, transpose_b=True)
```

이 외에도 CIFAR-10 데이터셋 기반 DDPM(Denoising Diffusion Probabilistic Models) 샘플 생성 실험까지 포함해, 픽셀 공간(DCGAN/DDPM) · 잠재 변수(CVAE) · 그래프(VGAE) 계보의 핵심 구현 패턴을 정리했다.
