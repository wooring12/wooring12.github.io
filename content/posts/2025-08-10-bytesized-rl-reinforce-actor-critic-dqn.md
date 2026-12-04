---
title: "[ByteSizedJupyter] 강화학습 실습: REINFORCE, Actor-Critic, DQN (Pendulum-v1)"
date: 2025-08-10T10:00:00+09:00
weight: 1
description: "연속 제어 환경 Pendulum-v1에서 구현한 REINFORCE, TD 기반 Actor-Critic, 이산 행동 DQN 아키텍처와 구현 트릭 비교."
tags: ["Reinforcement-Learning", "REINFORCE", "Actor-Critic", "DQN", "PyTorch", "Pendulum"]
series: ["ByteSizedJupyter — RL · NLP 실습"]
math: true
---

`ByteSizedJupyter`의 `Reinforcement Learning` 디렉터리에서 다룬 정책 경사(Policy Gradient)와 가치 기반(Value-based) 강화학습 구현 3종(`Reinforce.ipynb`, `actorcritic.ipynb`, `pendulum_dqn.ipynb`)을 정리한 문서다.

## 1. 공통 실험 환경: `Pendulum-v1`

- **상태 공간(3차원)**: `Box([-1, -1, -8], [1, 1, 8])` — $$(\cos\theta, \sin\theta, \dot{\theta})$$
- **행동 공간(1차원 연속)**: `Box(-2.0, 2.0)` — 진자에 가하는 토크(Torque)
- **보상 함수**:

$$r = -\left(\theta^2 + 0.1 \cdot \dot{\theta}^2 + 0.001 \cdot u^2\right)$$

진자를 수직 위($$\theta=0$$)로 세운 채 각속도와 토크 사용량을 최소화하는 것이 목표다.

---

## 2. REINFORCE (몬테카를로 정책 경사)

연속 행동 공간에 대응하기 위해 신경망이 평균 $$\mu$$와 로그 표준편차 $$\log\sigma$$를 출력하고, 정규분포 샘플에 `tanh`를 취해 `[-1, 1]`로 제한한 뒤 환경 스케일(`2.0 * a`)을 곱한다.

### 구현 핵심 포인트

- **Orthogonal 초기화**: `nn.init.orthogonal_`와 계층별 `calculate_gain`('relu', 'linear', 'tanh')을 적용해 초기 정책 분산 폭주를 억제한다.
- **표준편차 안정화**: `log_std = torch.tanh(self.log_std_layer(x))` 후 `log_std.exp()`를 반환해 표준편차를 양수 유한 구간 `[e^-1, e^1]`으로 제한한다.
- **몬테카를로 Return $$G_t$$**: 에피소드 종료 후 버퍼를 역순 순회하며 할인 누적 보상 $$G_t = r_t + \gamma G_{t+1}$$(`gamma=0.9`)을 계산해 정책을 업데이트한다.

```python
class Policy(nn.Module):
    def __init__(self, state_dim, action_dim):
        super().__init__()
        self.input_layer = nn.Linear(state_dim, 512)
        self.mu_layer = nn.Linear(512, action_dim)
        self.log_std_layer = nn.Linear(512, action_dim)

        nn.init.zeros_(self.input_layer.bias.data)
        nn.init.zeros_(self.mu_layer.bias.data)
        nn.init.zeros_(self.log_std_layer.bias.data)

        nn.init.orthogonal_(self.input_layer.weight.data, nn.init.calculate_gain("relu"))
        nn.init.orthogonal_(self.mu_layer.weight.data, nn.init.calculate_gain("linear"))
        nn.init.orthogonal_(self.log_std_layer.weight.data, nn.init.calculate_gain("tanh"))

    def forward(self, x):
        x = F.relu(self.input_layer(x))
        mu = self.mu_layer(x)
        log_std = torch.tanh(self.log_std_layer(x))
        return mu, log_std.exp()
```

---

## 3. Actor-Critic (TD 기반 동시 학습)

REINFORCE는 에피소드가 끝날 때까지 기다려야 하므로 분산이 크다. Actor-Critic은 상태 가치 $$V(s)$$를 추정하는 `Critic`을 추가해 매 스텝 TD 오차(Temporal Difference Error)로 `Actor`와 `Critic`을 동시에 갱신한다.

- **Actor**: `F.softplus(self.fc_std(x))`로 표준편차 양수 보장 후 `torch.distributions.Normal(mu, std)`에서 행동 샘플링
- **Critic**: 은닉층 64×64를 거쳐 스칼라 상태 가치 $$V(s)$$ 출력
- **TD 타깃**: $$\text{target} = r + \gamma V(s') (1 - \text{done})$$, `gamma=0.99`, `actor_lr=1e-4`, `critic_lr=1e-3`

```python
value = self.critic(state)
next_value = self.critic(next_state)

target = reward + self.gamma * next_value * (1 - done)
td_error = target - value
```

**구현 시 주의할 점**: 에피소드 학습 루프 바깥에서 에이전트(`ActorCriticAgent`)를 1회만 생성해야 학습 가중치가 누적된다. 루프 내부에서 매 에피소드마다 객체를 재생성하면 이전 에피소드의 학습 상태가 초기화된다.

---

## 4. DQN (연속 행동 이산화 + Replay Buffer)

DQN은 본래 이산 행동 공간을 전제로 하므로 `Pendulum-v1`의 연속 토크 `[-2, 2]`를 9개 구간(`action_dim=9`)으로 이산화하여 접근했다.

- **네트워크 구조**: `Linear(3, 64) → Linear(64, 32) → Linear(32, 9)` (`lr=0.01`)
- **경험 재사용**: `deque(maxlen=1_000_000)` 기반 `ReplayBuffer`, 배치 크기 64
- **타깃 안정화**: 할인율 `gamma=0.98`, 소프트 타깃 업데이트 계수 `tau=0.01`, $\epsilon$-greedy 탐색(`1.0 → 0.001`, decay `0.98`)

---

## 5. 세 알고리즘 구조 비교

| 항목 | REINFORCE | Actor-Critic | DQN |
| :--- | :--- | :--- | :--- |
| **행동 공간 처리** | 연속 (`Normal` + `tanh`) | 연속 (`Normal`) | 이산 (`action_dim=9` 양자화) |
| **갱신 시점** | 에피소드 종료 후(MC) | 매 스텝(TD) | 배치 샘플링(Off-policy) |
| **네트워크 구성** | Policy 1개 (512 hidden) | Actor + Critic (64 hidden) | Q + Target Q (64→32) |
| **분산/안정성 기법** | Orthogonal init, multi-seed | TD 타깃, 학습률 분리 | ReplayBuffer, Target Net(`tau=0.01`) |
