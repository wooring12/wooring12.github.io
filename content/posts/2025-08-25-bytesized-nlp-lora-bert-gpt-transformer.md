---
title: "[ByteSizedJupyter] NLP & 트랜스포머: BERT/GPT 추출 요약, KoBERT LoRA 튜닝, Transformer 구현"
date: 2025-08-25T10:00:00+09:00
weight: 2
description: "BERT·GPT-2 문장 임베딩 기반 추출 요약 ROUGE 비교, PEFT LoRA 파라미터 효율 튜닝 및 KoBERT r값 하이퍼파라미터 실험, TensorFlow Transformer 핵심 구현 정리."
tags: ["NLP", "BERT", "GPT-2", "LoRA", "PEFT", "KoBERT", "Transformer"]
series: ["ByteSizedJupyter — RL · NLP 실습"]
math: true
---

`ByteSizedJupyter`의 `NLP` 디렉터리와 루트 Transformer 실습 노트북에서 진행한 4가지 핵심 실험(`2. BERT_GPT_SUMMARY`, `LoRA_Tuning_PEFT`, `APPEACH KoBERT LoRA R값 튜닝`, `심화2_트랜스포머_쉽게구현해보기`)을 통합 정리한 글이다.

## 1. BERT vs GPT-2 문장 임베딩 기반 추출 요약 비교

영문 뉴스 기사를 문장 단위로 분리하고 불용어·특수문자를 정제한 뒤, `bert-base-uncased`와 `gpt2`의 마지막 은닉 상태 평균(`torch.mean(all_hidden_states, dim=1)`)으로 문장 임베딩을 추출해 코사인 유사도 기반으로 요약문을 선택하고 ROUGE 점수를 비교했다.

| 모델 | ROUGE-1 F1 | ROUGE-2 F1 | ROUGE-L F1 | 비고 |
| :--- | :---: | :---: | :---: | :--- |
| **BERT (`bert-base-uncased`)** | **0.1795** | **0.0213** | **0.1795** | 양방향 문맥 평균 임베딩으로 핵심 문장 포착 우위 |
| **GPT-2 (`gpt2`)** | 0.1159 | 0.0000 | 0.1159 | 단방향 자기회귀 은닉 상태 평균으로 문장 유사도 분별력 하락 |

**참고**: 양방향 인코더인 BERT의 평균 풀링 표현이 단방향 디코더인 GPT-2보다 문장 간 의미 유사도 계산에 유리하며, 실제 구현 시 토크나이저와 모델의 `vocab_size`(BERT 30,522 / GPT-2 50,257)를 일치시켜 인덱스 클리핑 오류를 방지해야 한다.

---

## 2. PEFT LoRA 파인튜닝 (`bloomz-560m`)

대규모 언어 모델의 전체 가중치를 고정(freeze)한 채 저랭크 분해 행렬만 학습하는 **LoRA(Low-Rank Adaptation)**를 Hugging Face `peft` 라이브러리로 적용했다.

```python
from peft import LoraConfig, get_peft_model

lora_config = LoraConfig(
    r=4,
    lora_alpha=1,
    target_modules=["query_key_value"],
    lora_dropout=0.05,
    bias="lora_only",
    task_type="CAUSAL_LM",
)

peft_model = get_peft_model(foundation_model, lora_config)
peft_model.print_trainable_parameters()
# trainable params: 466,944 || all params: 559,607,808 || trainable%: 0.0834
```

- `bigscience/bloomz-560m` 모델에 `awesome-chatgpt-prompts` 상위 50개 샘플만 투입해 3 에포크(`learning_rate=3e-2`) 학습했다.
- 전체 5억 5,960만 파라미터 중 **0.0834%(약 46.7만 개)**만 학습했음에도, 사전학습 모델의 단문 응답이 프롬프트 엔지니어링 형식의 응답 패턴으로 전환됐다.

---

## 3. KoBERT + APEACH 혐오 표현 분류 LoRA `r` 값 튜닝 실험

한국어 데이터셋 `jason9693/APEACH`와 `monologg/kobert` 이진 분류 모델(`batch_size=8`, `lr=5e-5`, `epochs=5`)을 대상으로 LoRA 랭크 `r ∈ [4, 8, 16, 32, 64, 128]` 변화에 따른 성능과 타깃 Linear 레이어별 민감도를 측정했다.

### `r=8` 조건 에포크별 검증 추이 (최고 성능)

| Epoch | Train Loss | Train F1 | Eval Loss | Eval Accuracy | Eval F1 | Eval Precision | Eval Recall |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 1 | 0.6019 | 0.7185 | 0.5479 | 0.7072 | 0.7691 | 0.6430 | 0.9568 |
| 2 | 0.4987 | 0.7853 | 0.4995 | 0.7472 | 0.7911 | 0.6836 | 0.9386 |
| 3 | 0.4425 | 0.8165 | 0.4900 | 0.7581 | 0.7973 | 0.6959 | 0.9334 |
| **4** | 0.3856 | 0.8463 | **0.4538** | **0.7859** | **0.8107** | **0.7381** | 0.8991 |
| 5 | 0.3434 | 0.8669 | 0.4773 | 0.7817 | 0.8092 | 0.7298 | 0.9079 |

- 테스트한 랭크 범위(`[4, 8, 16, 32, 64, 128]`) 중 **`r=8`, Epoch 4에서 최고 Eval F1 `0.8107`**을 기록했다. Epoch 5에서는 Train F1이 `0.8669`까지 올랐지만 Eval Loss가 `0.4538 → 0.4773`으로 반등해 과적합이 시작됐다.
- 이후 `r=4` 고정 상태에서 `model.named_modules()`로 추출한 모든 `nn.Linear` 레이어를 순회하며 LoRA 적용 위치별 영향을 별도로 탐색했다.

---

## 4. TensorFlow 2 Transformer 핵심 모듈 구현

포르투갈어-영어 번역 데이터를 기반으로 Transformer의 4대 핵심 구성 요소를 직접 구현한 노트북(`심화2_트랜스포머_쉽게구현해보기`)의 요약이다.

1. **Positional Encoding**: 순환 구조 없이 토큰 위치 정보를 주입하기 위해 사인/코사인 주파수 인코딩($$\text{pos} / 10000^{2i / d_{\text{model}}}$$)을 계산한다.
2. **Scaled Dot-Product Attention**: 내적 스케일링($$1/\sqrt{d_k}$$)과 마스크(`-1e9` 가산 후 Softmax)를 적용해 패딩 및 미래 토큰을 차단한다.

```python
def scaled_dot_product_attention(q, k, v, mask=None):
    matmul_qk = tf.matmul(q, k, transpose_b=True)
    dk = tf.cast(tf.shape(k)[-1], tf.float32)
    scaled_attention_logits = matmul_qk / tf.math.sqrt(dk)

    if mask is not None:
        scaled_attention_logits += (mask * -1e9)

    attention_weights = tf.nn.softmax(scaled_attention_logits, axis=-1)
    output = tf.matmul(attention_weights, v)
    return output, attention_weights
```

3. **Multi-Head Attention**: `(batch_size, seq_len, d_model)` 텐서를 `num_heads`개로 분할(`depth = d_model // num_heads`)·전치해 병렬 어텐션을 수행한 뒤 다시 결합한다.
4. **Look-ahead Mask**: 디코더의 자기회귀 학습 시 현재 시점 $$t$$가 미래 시점 $$t+1, \dots$$의 정답 토큰을 참조하지 못하도록 `1 - tf.linalg.band_part(tf.ones((size, size)), -1, 0)` 상삼각 행렬 마스크를 생성해 패딩 마스크와 `tf.maximum`으로 결합한다.
