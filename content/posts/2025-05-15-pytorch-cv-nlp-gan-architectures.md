---
title: "PyTorch 주요 아키텍처 실습: CNN(CIFAR-10), RNN/LSTM, U-Net, Lightning GAN"
date: 2025-05-15T10:00:00+09:00
weight: 2
description: "CIFAR-10 CNN 분류기, One-Hot 기반 TextRNN/TextLSTM 단어 예측, Pascal VOC U-Net 세그멘테이션, PyTorch Lightning GAN 구조 정리."
tags: ["PyTorch", "CNN", "RNN", "LSTM", "U-Net", "GAN"]
series: ["Deep Learning & PyTorch 실험 기록"]
---

`Pytorch-tutorials-` 저장소의 응용 아키텍처 노트북 4편(`cnn_cifar10_tutorial`, `pytorch_rnn_and_lstm_npl_example`, `pytorch_u_net_implement`, `GAN_pytorch`)을 정리한 문서다.

## 1. CNN: CIFAR-10 이미지 분류 (`cnn_cifar10_tutorial`)

RGB 3채널(`32x32`) CIFAR-10 데이터를 `[-1, 1]` 범위로 정규화한 뒤, 2개의 합성곱-풀링 블록과 3개의 완전연결 계층으로 구성된 `Net`으로 10개 클래스를 분류한다.

```python
import torch
import torch.nn as nn
import torch.nn.functional as F
import torchvision.transforms as transforms

transform = transforms.Compose([
    transforms.ToTensor(),
    transforms.Normalize((0.5, 0.5, 0.5), (0.5, 0.5, 0.5)),
])

class Net(nn.Module):
    def __init__(self):
        super().__init__()
        self.conv1 = nn.Conv2d(3, 6, 3)
        self.pool = nn.MaxPool2d(2, 2)
        self.conv2 = nn.Conv2d(6, 16, 5)
        self.fc1 = nn.Linear(16 * 5 * 5, 120)
        self.fc2 = nn.Linear(120, 84)
        self.fc3 = nn.Linear(84, 10)

    def forward(self, x):
        x = self.pool(F.relu(self.conv1(x)))
        x = self.pool(F.relu(self.conv2(x)))
        x = torch.flatten(x, 1)
        x = F.relu(self.fc1(x))
        x = F.relu(self.fc2(x))
        return self.fc3(x)
```

`CrossEntropyLoss`와 `SGD(lr=0.002, momentum=0.9)`로 2 에포크 학습 시 미니배치 손실이 `2.239 → 1.267`로 감소했고, 테스트셋 10,000장 기준 전체 정확도 `54%`를 기록했다(예: `dog` 72.8%, `plane` 61.0%, `cat` 28.4%, `bird` 30.6%).

---

## 2. RNN & LSTM: 다음 단어 예측 (`pytorch_rnn_and_lstm_npl_example`)

6개 단문(`"i like dog"` 등)에서 앞 두 단어를 One-Hot 인코딩해 세 번째 단어를 맞추는 모델이다. PyTorch 순환 계층은 기본 입력 차원 순서가 `(seq_len, batch, input_size)`이므로 `X.transpose(0, 1)`로 축을 바꾼 뒤 마지막 시점 은닉 상태(`outputs[-1]`)로 선형 분류를 수행한다.

```python
class TextRNN(nn.Module):
    def __init__(self, n_class, n_hidden):
        super().__init__()
        self.rnn = nn.RNN(input_size=n_class, hidden_size=n_hidden)
        self.W = nn.Parameter(torch.randn([n_hidden, n_class]))
        self.b = nn.Parameter(torch.randn([n_class]))

    def forward(self, hidden, X):
        X = X.transpose(0, 1)
        outputs, hidden = self.rnn(X, hidden)
        outputs = outputs[-1]
        return torch.mm(outputs, self.W) + self.b

class TextLSTM(nn.Module):
    def __init__(self, n_class, n_hidden):
        super().__init__()
        self.lstm = nn.LSTM(input_size=n_class, hidden_size=n_hidden)
        self.W = nn.Parameter(torch.randn([n_hidden, n_class]))
        self.b = nn.Parameter(torch.randn([n_class]))

    def forward(self, hidden_and_cell, X):
        X = X.transpose(0, 1)
        outputs, _ = self.lstm(X, hidden_and_cell)
        outputs = outputs[-1]
        return torch.mm(outputs, self.W) + self.b
```

### 비교 및 구현 메모

- **상태 전달 구조**: `nn.RNN`은 `hidden` 텐서 하나만 받지만, `nn.LSTM`은 `(hidden, cell)` 튜플을 전달해야 한다.
- **단일 레이어 Dropout 주의**: `num_layers=1` 상태에서 `dropout=0.3`을 전달하면 PyTorch가 `"dropout option adds dropout after all but last recurrent layer"` 경고를 출력하며 실제로 적용되지 않는다.
- **수렴 결과(500 에포크, Adam `lr=0.01`)**: `TextRNN` 최종 손실 `0.012696`, `TextLSTM` 최종 손실 `0.010986`으로 두 모델 모두 6개 문장 예측을 정확히 복원했다.

---

## 3. U-Net: Pascal VOC 2007 시맨틱 세그멘테이션 (`pytorch_u_net_implement`)

Pascal VOC 2007 데이터셋(20개 객체 + 배경 = 21클래스)을 대상으로 Albumentations 증강(`Resize(256, 256)`, `HorizontalFlip`, `VerticalFlip`, `Normalize`)을 적용해 학습하는 U-Net 구현이다. VOC 마스크 내 경계 인덱스(`255`, 즉 `gt > 20`)는 배경(`0`)으로 치환해 `CrossEntropyLoss` 학습에 맞춘다.

```python
class ConvBlock(nn.Module):
    def __init__(self, in_channels, out_channels, mid_channels=None):
        super().__init__()
        if mid_channels is None:
            mid_channels = out_channels
        self.conv1 = nn.Conv2d(in_channels, mid_channels, kernel_size=3, padding=1)
        self.bn1 = nn.BatchNorm2d(mid_channels)
        self.conv2 = nn.Conv2d(mid_channels, out_channels, kernel_size=3, padding=1)
        self.bn2 = nn.BatchNorm2d(out_channels)

    def forward(self, x):
        x = F.relu(self.bn1(self.conv1(x)))
        return F.relu(self.bn2(self.conv2(x)))

class Down(nn.Module):
    def __init__(self, in_channels, out_channels):
        super().__init__()
        self.maxpool_conv = nn.Sequential(
            nn.MaxPool2d(2),
            ConvBlock(in_channels, out_channels),
        )

    def forward(self, x):
        return self.maxpool_conv(x)

class Up(nn.Module):
    def __init__(self, in_channels, out_channels):
        super().__init__()
        self.up = nn.Upsample(scale_factor=2, mode="bilinear")
        self.conv = ConvBlock(in_channels, out_channels, in_channels // 2)

    def forward(self, x1, x2):
        x1 = self.up(x1)
        x = torch.cat([x2, x1], dim=1)  # 인코더 skip connection과 채널 결합
        return self.conv(x)
```

전체 `UNet`은 인코더 채널 `64 → 128 → 256 → 512 → 512`로 다운샘플링한 뒤, `Up(1024, 256) → Up(512, 128) → Up(256, 64) → Up(128, 64)`와 `1x1 Conv(64, 21)`로 원본 해상도 로짓을 출력한다.

---

## 4. PyTorch Lightning 기반 GAN 골격 (`GAN_pytorch`)

PyTorch Lightning의 `LightningDataModule`로 MNIST(55,000 train / 5,000 val / 10,000 test)를 분리하고, CNN 기반 판별자(`Discriminator`)와 전치 합성곱 기반 생성자(`Generator`)를 모듈화했다.

```python
class Discriminator(nn.Module):
    def __init__(self):
        super().__init__()
        self.conv1 = nn.Conv2d(1, 10, kernel_size=5)
        self.conv2 = nn.Conv2d(10, 20, kernel_size=5)
        self.conv2_drop = nn.Dropout2d()
        self.fc1 = nn.Linear(320, 50)
        self.fc2 = nn.Linear(50, 1)

    def forward(self, x):
        x = F.relu(F.max_pool2d(self.conv1(x), 2))
        x = F.relu(F.max_pool2d(self.conv2_drop(self.conv2(x)), 2))
        x = x.view(-1, 320)
        x = F.relu(self.fc1(x))
        x = F.dropout(x, training=self.training)
        return torch.sigmoid(self.fc2(x))

class Generator(nn.Module):
    def __init__(self, latent_dim):
        super().__init__()
        self.lin1 = nn.Linear(latent_dim, 7 * 7 * 64)
        self.ct1 = nn.ConvTranspose2d(64, 32, 4, stride=2)  # [B, 32, 16, 16]
        self.ct2 = nn.ConvTranspose2d(32, 16, 4, stride=2)  # [B, 16, 34, 34]
        self.conv = nn.Conv2d(16, 1, kernel_size=7)         # [B, 1, 28, 28]

    def forward(self, x):
        x = F.relu(self.lin1(x)).view(-1, 64, 7, 7)
        x = F.relu(self.ct1(x))
        x = F.relu(self.ct2(x))
        return self.conv(x)
```

`Generator`는 `ConvTranspose2d(kernel=4, stride=2)`를 두 번 적용해 `7x7 → 16x16 → 34x34`로 키운 뒤 마지막 `7x7` 유효 패딩(`padding=0`) 합성곱으로 `28x28` 출력을 맞추는 것이 특징이다.
