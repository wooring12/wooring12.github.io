---
title: "파라메트릭 활성화 함수(abTanh, abReLU) 설계와 XOR·Transformer 실험"
date: 2025-06-05T10:00:00+09:00
weight: 3
description: "학습 가능한 스케일(a)과 시프트(b) 파라미터를 도입한 abTanh·abReLU 활성화 함수 수식, Keras Layer 구현, XOR 결정 경계 및 Transformer FFN 실험 요약."
tags: ["Activation-Function", "abTanh", "abReLU", "TensorFlow", "Transformer"]
series: ["Deep Learning & PyTorch 실험 기록"]
math: true
---

`Parametric-Activation-Function` 저장소에서 진행한 활성화 함수 확장 실험을 정리한 글이다. 기존 고정 활성화 함수(`tanh`, `ReLU`)에 학습 가능한 스케일 파라미터 $$a$$와 평행 이동 파라미터 $$b$$를 부여했을 때 결정 경계 형성 속도와 표현력이 어떻게 달라지는지 확인했다.

## 1. `abTanh` 수식과 Keras 커스텀 레이어

표준 하이퍼볼릭 탄젠트 $$\tanh(x)$$에 뉴런(또는 채널) 단위의 학습 가능 가중치 $$a, b$$를 추가해 다음과 같이 정의한다.

$$f(x) = a \cdot \tanh(x - b)$$

- **$$b$$ (Shift)**: 활성화 중심점을 입력 분포에 맞게 좌우로 이동한다.
- **$$a$$ (Scale)**: 출력 진폭과 기울기 강도를 조절해 다음 계층으로 전달되는 신호 크기를 동적으로 증폭·감쇠한다.

```python
import tensorflow as tf
from tensorflow.keras import layers

class abTanh(layers.Layer):
    def __init__(self, units=None, init_a=7, init_b=0, **kwargs):
        super(abTanh, self).__init__(**kwargs)
        self.units = units
        self.init_a = init_a
        self.init_b = init_b

    def build(self, input_shape):
        units_shape = self.units if self.units else input_shape[1:]
        self.b = self.add_weight(
            shape=units_shape,
            initializer=tf.constant_initializer(self.init_b),
            trainable=True,
            name="b",
        )
        self.a = self.add_weight(
            shape=units_shape,
            initializer=tf.constant_initializer(self.init_a),
            trainable=True,
            name="a",
        )

    def call(self, inputs, **kwargs):
        x = tf.subtract(inputs, self.b)
        x = tf.nn.tanh(x)
        x = tf.multiply(x, self.a)
        return x
```

---

## 2. XOR 문제 비교 실험 (`abTanh` vs `tanh`)

2차원 입력 `(2,) → Dense(10) → Activation → Dense(1, sigmoid)` 구조로 XOR 데이터(`[[0,0],[0,1],[1,0],[1,1]] → [0,1,1,0]`)를 `Adam` + `binary_crossentropy` 조건에서 1,000 에포크 학습했다.

### 실험 관찰

1. **초기 손실과 수렴 예측값**:
   - `abTanh(init_a=7, init_b=0)` 적용 모델은 초기 출력 스케일이 커 Epoch 1 손실이 `1.0377`로 높게 시작하나, 학습 후 4개 입력에 대해 `[0.0179, 0.9753, 0.9801, 0.0239]`로 더 날카롭게 0과 1에 근접한 확률을 출력했다(`XOR-visual-abtanh` 버전은 `[0.0618, 0.9180, 0.9294, 0.0860]`).
   - 동일 구조의 기본 `tanh` 모델은 `[0.0389, 0.8981, 0.9177, 0.0943]`으로 수렴했다.
2. **학습된 $$a, b$$ 가중치 분포**:
   - 초기값 `a=7.0, b=0.0`에서 출발해 1,000 에포크 후 `b`는 `[-0.474, +0.247]` 구간으로 분산 이동했고, `a`는 `[6.850, 8.134]` 범위로 뉴런별 스케일이 차별화됐다.
3. **결정 경계와 기울기 추적**:
   - 에포크별 결정 경계 등고선(`decision_boundary_epoch_*.png`) 및 `GradientTape` 기반 레이어별 그래디언트 히스토그램을 100 에포크 단위로 추적해 `abTanh`의 은닉층 기울기 분포 변화를 확인했다.

---

## 3. Transformer FFN에 `abReLU` 적용 실험

두 번째 실험에서는 포르투갈어-영어 번역 데이터셋(`ted_hrlr_translate/pt_to_en`) 기반 Transformer(`num_layers=4`, `d_model=128`, `dff=512`, `num_heads=8`, `dropout=0.1`)의 Point-wise Feed-Forward Network 내부 ReLU를 파라메트릭 `abReLU`로 교체했다.

```python
class abRelu(tf.keras.layers.Layer):
    def __init__(self, initial_a=6.0, initial_b=0.0):
        super(abRelu, self).__init__()
        self.initial_a = initial_a
        self.initial_b = initial_b

    def build(self, input_shape):
        self.a = self.add_weight(
            shape=(input_shape[-1],),
            initializer=tf.keras.initializers.Constant(self.initial_a),
            trainable=True,
            name="a",
        )
        self.b = self.add_weight(
            shape=(input_shape[-1],),
            initializer=tf.keras.initializers.Constant(self.initial_b),
            trainable=True,
            name="b",
        )
        super(abRelu, self).build(input_shape)

    def call(self, inputs):
        return tf.where(inputs >= 0, self.a * (inputs - self.b), 0)
```

### 실험 기록 및 구현 검토

- `initial_a` 값을 `[1.0, 2.0, 3.0, 4.0, 5.0, 6.0]`(`initial_b=0.0`)으로 바꿔가며 Train/Validation Loss 및 Accuracy CSV(`result-para/a*.csv`)를 수집했다.
- `initial_a=6.0, initial_b=0.0` 설정에서 Epoch 1 `Val Loss 6.2081 / Val Acc 0.0492`에서 출발해 Epoch 32 시점 `Train Loss 3.2718 (Acc 0.4182)`, `Val Loss 3.2307 (Acc 0.4541)`까지 개선됐다.
- **코드 리뷰 포인트**: 위 `abRelu.call()`은 조건식을 `inputs >= 0`으로 두어 `b != 0`일 때 `x = b`가 아니라 `x = 0`에서 불연속 점프가 발생한다. 연속적인 구간 선형(piecewise linear) 특성을 유지하려면 조건을 `inputs >= self.b`로 두어야 한다(`Generative_model`의 PyTorch `abReLU` 구현에서는 `x >= self.b`로 보완했다).

---

## 4. 요약

- `abTanh`와 `abReLU`는 출력 진폭($$a$$)과 활성 임계점($$b$$)을 역전파로 직접 학습해 비선형 결정 경계를 빠르게 형성하는 데 유효했다.
- 다만 `initial_a` 값이 클수록 초기 출력 분산이 커져 초기 손실 스파이크에 민감하므로, 적용 계층 앞뒤의 정규화(`LayerNormalization`)와 연속 임계 조건(`inputs >= b`) 설계가 안정성에 직접적인 영향을 준다.
