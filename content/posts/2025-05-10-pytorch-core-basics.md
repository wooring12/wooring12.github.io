---
title: "PyTorch 핵심 기초 정리: Tensor, Autograd, Module과 학습 루프"
date: 2025-05-10T10:00:00+09:00
weight: 1
description: "PyTorch 텐서 연산과 NumPy 브리지, Transform, nn.Module 모델 정의, 동적 연산 그래프(Autograd) 및 야코비안 곱, 학습·검증 루프와 state_dict 저장 정리."
tags: ["PyTorch", "Tensor", "Autograd", "nn.Module", "Optimization"]
series: ["Deep Learning & PyTorch 실험 기록"]
math: true
---

`Pytorch-tutorials-` 저장소의 기초 튜토리얼 6개(`tensorqs`, `transforms`, `buildmodel`, `autogradqs`, `optimization`, `pytorch_tutorial_quick_nn`)를 하나의 레퍼런스로 통합 정리한 글이다.

## 1. Tensor 초기화, 연산 및 NumPy 브리지

PyTorch의 기본 데이터 구조인 `torch.Tensor`는 GPU 가속과 자동 미분을 지원한다는 점을 제외하면 `numpy.ndarray`와 유사한 인터페이스를 가진다.

```python
import torch
import numpy as np

# 1) 직접 생성 및 NumPy 변환
data = [[1, 2], [3, 4]]
x_data = torch.tensor(data)
x_np = torch.from_numpy(np.array(data))

# 2) 기존 텐서 속성 유지 / 덮어쓰기
x_ones = torch.ones_like(x_data)
x_rand = torch.rand_like(x_data, dtype=torch.float)
```

### `torch.cat`과 `torch.stack`의 차이

- `torch.cat([t1, t2], dim=1)`: 기존 차원(`dim=1`) 방향으로 텐서를 이어 붙인다. 전체 차원 수는 변하지 않는다.
- `torch.stack([t1, t2], dim=1)`: 지정한 위치에 **새로운 차원**을 추가해 텐서를 쌓는다.

### 주요 연산 및 주의사항

- **행렬 곱 vs 요소별 곱**: `@` / `torch.matmul()`은 행렬 곱, `*` / `torch.mul()`은 요소별 곱(Hadamard product)을 수행한다.
- **In-place 연산(`_` 접미사)**: `tensor.add_(5)`처럼 값을 제자리에서 덮어쓰는 연산은 메모리를 절약하지만 연산 이력이 소실되어 역전파 도함수 계산에 문제를 일으킬 수 있다.
- **NumPy 메모리 공유**: CPU 텐서(`t.numpy()`)와 NumPy 배열(`torch.from_numpy(n)`)은 동일 메모리 버퍼를 공유하므로 한쪽을 `add_()` 등으로 변경하면 다른 쪽 값도 함께 바뀐다.

---

## 2. 데이터 변환 (`ToTensor` & `Lambda`)

`torchvision.datasets`에서 이미지를 로드할 때 입력 변환(`transform`)과 정답 레이블 변환(`target_transform`)을 지정한다.

```python
import torch
from torchvision import datasets
from torchvision.transforms import ToTensor, Lambda

ds = datasets.FashionMNIST(
    root="data",
    train=True,
    download=True,
    transform=ToTensor(),  # PIL/ndarray -> FloatTensor, [0., 1.] 정규화
    target_transform=Lambda(
        lambda y: torch.zeros(10, dtype=torch.float).scatter_(
            dim=0, index=torch.tensor(y), value=1
        )
    ),
)
```

`Lambda` 변환은 정수 클래스 인덱스 `y`를 크기 10의 영 텐서 내 해당 위치에 `1`을 기록해 원-핫(One-hot) 벡터로 바꾼다.

---

## 3. 신경망 모델 구성 (`nn.Module`)

PyTorch 모델은 모두 `nn.Module`을 상속하며 `__init__`에서 계층을 선언하고 `forward`에서 순전파 흐름을 정의한다. 추론 시 `model.forward(x)`를 직접 호출하지 않고 `model(x)`를 호출해 내부 훅(Hook)이 함께 실행되도록 한다.

```python
import torch
from torch import nn

device = (
    "cuda" if torch.cuda.is_available()
    else "mps" if torch.backends.mps.is_available()
    else "cpu"
)

class NeuralNetwork(nn.Module):
    def __init__(self):
        super().__init__()
        self.flatten = nn.Flatten()
        self.linear_relu_stack = nn.Sequential(
            nn.Linear(28 * 28, 512),
            nn.ReLU(),
            nn.Linear(512, 512),
            nn.ReLU(),
            nn.Linear(512, 10),
        )

    def forward(self, x):
        x = self.flatten(x)
        logits = self.linear_relu_stack(x)
        return logits

model = NeuralNetwork().to(device)
```

- `nn.Flatten`: 배치 차원(`dim=0`)을 유지한 채 `28x28` 입력을 길이 `784` 벡터로 펼친다.
- `nn.Softmax(dim=1)`: 마지막 선형 계층이 반환하는 원시 점수 `logits`를 합이 1인 확률 분포로 변환한다.
- `model.named_parameters()`: 계층 이름, 크기, 가중치 텐서를 순회 조회할 수 있다.

---

## 4. 자동 미분 엔진 (`torch.autograd`)

`requires_grad=True`로 설정된 텐서와 연산들은 방향성 비순환 그래프(DAG)를 동적으로 구성한다. 순전파 결과 텐서의 `.grad_fn` 속성에 역전파용 도함수 함수 참조가 저장되며, `loss.backward()` 호출 시 연쇄 법칙을 통해 잎(leaf) 노드의 `.grad`에 변화도가 계산된다.

```python
x = torch.ones(5)
y = torch.zeros(3)
w = torch.randn(5, 3, requires_grad=True)
b = torch.randn(3, requires_grad=True)

z = torch.matmul(x, w) + b
loss = torch.nn.functional.binary_cross_entropy_with_logits(z, y)
loss.backward()

print(w.grad)
print(b.grad)
```

### 실전 주의사항 3가지

1. **추론 시 변화도 추적 비활성화**: 평가·추론 단계에서는 `with torch.no_grad():` 블록이나 `tensor.detach()`를 사용해 연산 그래프 유지를 끄고 속도와 메모리를 절약한다.
2. **변화도 누적(Accumulation)과 초기화**: `backward()`를 반복 호출하면 `.grad` 값이 덮어쓰이지 않고 누적된다. 따라서 매 스텝 `optimizer.zero_grad()`(또는 `grad.zero_()`)를 반드시 먼저 호출한다.
3. **벡터 출력의 야코비안 곱(Jacobian Product)**: 스칼라가 아닌 임의 텐서 `out`에 대해 미분할 때는 `out.backward(v, retain_graph=True)` 형태로 외부 벡터 $$v$$를 전달해 야코비안 곱 $$v^T \cdot J$$를 계산한다. PyTorch의 DAG는 `backward()` 직후 해제되므로 동일 그래프를 재사용할 때는 `retain_graph=True`가 필요하다.

---

## 5. 최적화 루프와 모델 저장/로드

학습은 **순전파 → 손실 계산 → 변화도 초기화(`zero_grad`) → 역전파(`backward`) → 가중치 갱신(`step`)** 순서로 반복된다. 평가 시에는 `model.eval()`과 `with torch.no_grad():`를 함께 적용해 Dropout/BatchNorm 동작을 고정하고 역전파 추적을 차단한다.

```python
loss_fn = nn.CrossEntropyLoss()
optimizer = torch.optim.SGD(model.parameters(), lr=1e-3)

def train_loop(dataloader, model, loss_fn, optimizer):
    size = len(dataloader.dataset)
    model.train()
    for batch, (X, y) in enumerate(dataloader):
        X, y = X.to(device), y.to(device)

        pred = model(X)
        loss = loss_fn(pred, y)

        optimizer.zero_grad()
        loss.backward()
        optimizer.step()

        if batch % 100 == 0:
            current = (batch + 1) * len(X)
            print(f"loss: {loss.item():>7f}  [{current:>5d}/{size:>5d}]")

def test_loop(dataloader, model, loss_fn):
    size = len(dataloader.dataset)
    num_batches = len(dataloader)
    model.eval()
    test_loss, correct = 0, 0

    with torch.no_grad():
        for X, y in dataloader:
            X, y = X.to(device), y.to(device)
            pred = model(X)
            test_loss += loss_fn(pred, y).item()
            correct += (pred.argmax(1) == y).type(torch.float).sum().item()

    test_loss /= num_batches
    correct /= size
    print(f"Test Accuracy: {(100 * correct):>0.1f}%, Avg loss: {test_loss:>8f}")
```

학습 완료 후 모델 가중치는 전체 객체 피클링 대신 `state_dict`만 저장·복원하는 방식이 권장된다.

```python
# 저장
torch.save(model.state_dict(), "model.pth")

# 로드
loaded_model = NeuralNetwork().to(device)
loaded_model.load_state_dict(torch.load("model.pth"))
loaded_model.eval()
```
