---
title: "[7편·스터디북] Go + Bubble Tea로 한글(CJK) 안 깨지는 실시간 에이전트 관제 TUI & 내장 요약 에이전트 구현기"
date: 2026-12-02T21:00:00+09:00
weight: 7
chapter: "7편"
description: "dok3orchestrator 단일 바이너리 안에 Bubble Tea 실시간 관제 TUI를 직접 내장하면서 해결한 CJK 표시 폭 정렬(EastAsianWidth=false), 3단 역할 박스, 회전 스피너 닷, 실시간 세션 JSONL 추적, 내장 경량 LLM 요약 에이전트(GOAL/PRESENT), 30조합 기하 단위 테스트와 한·중·영 SKILL.md 패키징을 스터디북으로 정리합니다."
tags: ["Go", "BubbleTea", "Lipgloss", "TUI", "CJK", "LLM", "dok3orchestrator"]
series: ["Lima + Rocky Linux 9.8 로컬 개발환경 & 셀프호스팅 구축기"]
---

`dok3orchestrator`는 가볍고 빠른 Go MCP 오케스트레이터이지만, 헤드리스 백그라운드로만 돌기 때문에 **"지금 어떤 워커가 무슨 목표(GOAL)로, 정확히 어떤 파일과 툴콜(PRESENT)을 실행 중인지"** 한눈에 보기 어렵다는 한계가 있었습니다.

이 스터디북에서는 별도 외부 앱을 만들지 않고 **`dok3orchestrator` 단일 바이너리 본체에 `dok3orchestrator tui` (별칭 `console`)를 직접 내장**하면서 마주한 핵심 설계와 실전 해결 기법을 정리합니다.

> **30초 핵심 요약 (TL;DR)**
> - **디자인과 로직 분리**: 디자인(`theme.go` · `layout.go` · `view.go`)과 로직(`model.go` · `collector.go` · `session_tail.go` · `summarizer.go` · `run.go`)을 명확히 분리.
> - **한글 테두리 깨짐 완벽 해결**: `runewidth.DefaultCondition.EastAsianWidth = false`로 고정해 한글(2칸)과 기호·닷·테두리(1칸) 폭을 터미널 실제 렌더링과 1:1 일치시킴.
> - **실시간 행동 추적**: 보드 JSON만 보면 `"실행 중"`밖에 안 나온다. `pi`/`codex`의 **라이브 세션 JSONL을 `session_ref`로 직접 tail**해 최신 툴콜·토큰·사고 단계를 0ms로 뽑아낸다.
> - **배치 격리 & VRAM 보호**: 기본 필터를 `ACTIVE`(현재 배치)로 두고, 요약 에이전트가 워커의 `defaultModel`을 그대로 공유(`enable_thinking: false`)해 단일 GPU 모델 스왑(502)을 없앴다.

---

## 1. 아키텍처: 역할별 3단 박스 + 우측 5개 인스펙터 탭

```text
 DOK3 ECOSYSTEM │ ws:oyr.io │ ●GW:4000 │ ●qwen3.8-27b │ ⠋ SUM │ 8req 20t/s │ [LIGHT]
╭─ ORCHESTRATOR ─────── leader · term 1 ─╮ ╭─ WORKERS · codex ────────────── L 1-26/48 ─╮
│ ⠋ agy [leader · term 1]        WORKING │ │  1:Live   2:Diff   3:LLM   4:Msg   5:Infra │
│   ◎ GOAL   : 멀티 에이전트 분업 조율    │ │ ────────────────────────────────────────── │
│   ◉ PRESENT: codex · pi 2개 진행 감시  │ │ ▸ 규격 요약 (실시간 JSONL 추적 / LLM 요약)  │
╰────────────────────────────────────────╯ │   ◎ GOAL   : 7편 Bubble Tea TUI 스터디북    │
╭─ WORKERS ───── [ACTIVE] 2 run · 0 ok ─╮  │   ◉ PRESENT: 파일 읽기: internal/tui/view.go│
│ ⠋ codex [part7]    16.8k·3m12s WORKING │ │                                            │
│   ◎ GOAL   : 7편 Bubble Tea TUI 작성   │ │ ▸ WORK 요약                                │
│   ◉ PRESENT: 실행: cat internal/tui/…  │ │   ⠋ WORKING · codex · part7 · 16.8k tok    │
│ ⠋ pi [part6]        6.7k·3m13s WORKING │ │                                            │
│   ◎ GOAL   : 6편 오케스트레이션 작성    │ │ ▸ 실시간 행동 / 툴콜 ⠋ LIVE                │
│   ◉ PRESENT: 파일 작성: 06-orca-…md    │ │   ⠋ 파일 읽기: internal/tui/view.go        │
╰────────────────────────────────────────╯ │   · 실행: ls -la ~/ws/oyr.io/content/posts │
╭─ OTHER / AUXILIARY ──────── 4 active ─╮  │                                            │
│ ⠋ summarizer-agent (qwen3.8-27b) · …  │  │ ▸ 최근 LLM 호출 (상위 3건)                 │
│ ● orcad / ● llm-gateway / ● dok3-mcp  │  │   21:17:48 [200] qwen3.8-27b tok=678/46    │
╰────────────────────────────────────────╯ ╰────────────────────────────────────────────╯
```

### 소스 파일 역할 분리 (`internal/tui/`)

| 구분 | 파일명 | 핵심 책임 |
| :--- | :--- | :--- |
| **디자인 (UI)** | `theme.go` | TrueColor Light/Dark 팔레트(`t` 토글), 회전 스피너(`⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏`)·상태 닷 스타일 |
| **디자인 (기하)** | `layout.go` | CJK 표시 폭 계산, ANSI-safe 절단(`FitStyled`), 고정 폭·높이 박스(`RenderBox`, `JoinColumns`) |
| **디자인 (화면)** | `view.go` | 상단바, 좌측 3단 박스, 우측 5탭(`Live`/`Diff`/`LLM`/`Msg`/`Infra`), 도움말 오버레이 |
| **로직 (루프)** | `model.go` | Bubble Tea Elm 루프(`Init`/`Update`), 키보드·마우스 조종, `ACTIVE` 배치 필터 |
| **로직 (수집)** | `collector.go` | `Board.SnapshotWithPool` 락 안전 조회, `:4000`/`:8080` 헬스체크, OS PID, `git diff` |
| **로직 (실시간)** | `session_tail.go` | `pi`/`codex` 세션 JSONL 실시간 tail → 최신 툴콜·토큰·깔끔한 `GOAL` 추출 |
| **로직 (요약)** | `summarizer.go` | 경량 LLM 요약 에이전트 (`enable_thinking: false`, `<think>` 제거, 엄격 JSON 계약 + 폴백) |
| **진입/연결** | `run.go`, `internal/cli/tui.go` | env/`~/.pi/agent/models.json` 자동 감지, `dok3orchestrator tui` / `console` CLI 등록 |

---

## 2. 한글과 테두리가 절대 안 깨지는 핵심 비밀 (`layout.go`)

터미널 TUI에서 한국어가 들어가면 오른쪽 박스선(`│`)이 톱니처럼 밀리는 이유는 크게 두 가지입니다.

1. **바이트/룬 개수 착시**: `len(s)`나 `len([]rune(s))`는 한글 1글자를 `1`(또는 UTF-8 3바이트)로 세지만, 터미널 화면에서는 정확히 **2칸(2 cells)**을 차지합니다.
2. **`ko_KR.UTF-8`의 East Asian Ambiguous 함정**: 한국어 로캘에서 `go-runewidth` 기본값은 `EastAsianWidth = true`입니다. 이때 `●`, `◎`, `◉`, `⠋`, `─`, `│`, `…` 같은 기호를 **2칸**으로 착각하지만, 실제 macOS / Orca / Ghostty / xterm.js 터미널은 이 기호들을 **1칸**으로 그립니다.

### 해결 공식 3줄
```go
func init() {
    // 모호한 유니코드 기호(●◎◉⠋─│…)는 1칸, 한글(CJK)은 정확히 2칸으로 고정!
    runewidth.DefaultCondition.EastAsianWidth = false
}

func DisplayWidth(s string) int {
    return runewidth.StringWidth(ansi.Strip(s))
}
```
- **ANSI 컬러 보존 절단 (`FitStyled`)**: CSI 이스케이프 시퀀스(`\x1b[...m`)는 폭 0으로 통과시키고, 표시 폭이 `width`를 넘으면 문자 단위로 끊은 뒤 `\x1b[0m…`을 붙여 **색상이 테두리로 번지는 현상까지 차단**합니다.
- **고정 기하 박스 (`RenderBox`)**: 모든 내부 줄을 정확히 `width - 4`칸으로 패딩·절단하고, `innerH = height - 2`줄을 엄격히 맞춰 **어떤 긴 한글 로그가 들어와도 박스 크기가 1칸도 변하지 않습니다.**

---

## 3. 실전 테스트에서 찾아내 고친 3가지 UX·시스템 버그

실제로 `oyr.io` 멀티 워커 작업을 돌리며 TUI를 켜놓고 관찰한 덕분에, 코드만 봐서는 놓치기 쉬운 3가지 실전 문제를 즉시 잡았습니다.

### ① 과거 완료 워커가 새 작업에 섞여 보이는 문제 → `ACTIVE` 배치 필터
- **현상**: 작업 A가 끝난 뒤 작업 B를 시켰는데, 보드 JSON에 누적된 옛날 A 워커들이 목록에 계속 표시됨.
- **논리적 정답**: 무조건 다 보이거나(`ALL`), 끝나자마자 지우는(`WORKING`) 대신 **`ACTIVE` (현재 배치)**를 기본값으로 적용했습니다.
  - 실행 중 워커가 있으면 → 가장 먼저 시작된 `WORKING` 태스크의 `CreatedAt - 2분` 이후 항목만 표시(이전 완료 배치 자동 퇴장, 이번 배치에서 방금 끝난 워커는 결과 확인용으로 유지).
  - 실행 중 워커가 없으면 → 최근 15분 내 완료분(또는 최신 3건)만 유지.
  - Git 저장소 안에서 실행하면 자동으로 해당 워크스페이스만 포커스(`w`로 `ALL` 전환).

### ② `◉ PRESENT`에 `"실행 중"`만 뜨는 문제 → 라이브 세션 JSONL Tailer
- **현상**: `a2a_board.json`에는 작업이 끝나기 전까지 중간 과정이 기록되지 않아, 워커가 도는 동안 무의미한 고정 문구만 표시됨.
- **해결 (`session_tail.go`)**: `task.SessionRef`로 `pi`(`~/.pi/agent/sessions/.../*.jsonl`)와 `codex`(`~/.codex/sessions/.../*.jsonl`)의 실시간 세션 로그를 직접 tail해서 **실제 파일 읽기/쓰기/명령 실행 툴콜과 실시간 토큰 수**를 즉시 추출하고, `[1] Live` 탭 최상단을 **`규격 요약 → WORK 요약 → 실시간 행동/툴콜 (최신 상단 + 회전 닷)`** 순으로 배치했습니다.

### ③ 단일 GPU(`MODELS_MAX=1`) 모델 스왑 502 타임아웃
- **현상**: 워커는 `qwen3.8-27b`를 쓰는데 요약 에이전트가 `qwen3.8-27b-quick` 프리셋을 요청하자, `llama-server`가 모델 교체를 대기하다 40초 타임아웃(`HTTP 502`) 발생.
- **해결**:
  1. `run.go`가 워커의 `~/.pi/agent/settings.json`에 설정된 **`defaultModel`을 그대로 공유**하도록 변경(VRAM 스왑 0).
  2. `summarizer.go` 요청에 `"chat_template_kwargs": {"enable_thinking": false}`를 넣어 불필요한 추론 토큰 없이 **1~2초 만에 엄격 JSON(`{"goal","present","phase","blocker"}`)**을 받도록 경량화.

---

## 4. 풀 키보드·마우스 조종 레퍼런스

| 키 | 동작 |
| :--- | :--- |
| `↑` / `↓` (`k` / `j`) · 마우스 휠 | 좌측 카드 이동 (우측 포커스 시 스크롤) |
| `←` / `→` (`h` / `l`) | 좌측 생태계 ↔ 우측 인스펙터 포커스 / 탭 전환 |
| `1`~`5` · `Tab` / `Shift+Tab` | `[1] Live` · `[2] Diff` · `[3] LLM` · `[4] Msg` · `[5] Infra` 즉시 전환 |
| `PgUp` / `PgDn` (`u` / `d`), `g` / `G` | 우측 페이지 스크롤 · 맨 위 / 맨 아래 점프 |
| `z` / `Enter` | 우측 인스펙터 전체화면 줌 토글 |
| `f` / `w` | 필터(`ACTIVE`→`WORKING`→`FAILED`→`ALL`) / 워크스페이스 범위 전환 |
| `s` / `S` | 선택 카드 / 상위 전체 LLM `GOAL`·`PRESENT` 즉시 재요약 |
| `x` / `t` / `r` / `?` / `q` | 실행 중 워커 취소(`y/n`) / Light·Dark 테마 / 새로고침 / 도움말 / 종료 |

---

## 5. 자동 기하 검증 & 한·중·영 `SKILL.md` 패키징

### 30조합 레이아웃 자동 회귀 테스트 (`model_test.go`)
`go test -v ./internal/tui/...` 실행 시 아래 30개 조합을 매번 자동 렌더링해서 **단 1줄이라도 폭·높이가 어긋나면 테스트가 실패**하도록 못 박아 두었습니다:
- **해상도 3종** (`80x24`, `120x36`, `160x45`) × **5개 탭** × **Light/Dark 2종** = **30개 전체 프레임 매트릭스**
- 추가로 `TestParseStrictSummaryJSON`이 `<think>...</think>` 제거·코드펜스 제거·필수 필드 누락 차단을 검증합니다.

### 원본 README 무침습 + 글로벌 스킬화
- 업스트림 `dok3orchestrator`의 원본 `README`를 건드리지 않고, 새로 추가한 TUI 전용 설명서만 **`skills/dok3-orchestrator-tui/SKILL.md`** 1개 파일 안에 **한국어(`[KO]`) · 中文(`[ZH]`) · English(`[EN]`)**로 담아 GitLab MR `!2`와 글로벌 스킬 저장소(`~/workspace/skills`)에 동시 배포했습니다.

---

## 핵심 복습 체크리스트
- [ ] macOS/Orca 터미널에서 한글 TUI 테두리가 어긋날 때 `EastAsianWidth = false`가 해결책인 이유를 설명할 수 있는가?
- [ ] `a2a_board.json`만으로 실시간 `PRESENT`를 채울 수 없는 이유와 세션 JSONL tailing의 역할을 이해했는가?
- [ ] 단일 GPU 로컬 서버(`MODELS_MAX=1`)에서 요약 에이전트가 워커와 같은 `defaultModel`을 공유해야 하는 이유를 아는가?
- [ ] `cd ~/workspace/oyr.io && dok3orchestrator tui` 실행 후 `f`, `w`, `1~5`, `t`, `z`, `s` 키를 자유롭게 다룰 수 있는가?
