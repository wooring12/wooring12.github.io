---
title: "[6편·스터디북] 맥(ADE) + Lima Rocky 9.8 멀티 에이전트 오케스트레이션 — Orca · dok3orchestrator MCP · GitHub/GitLab 이중 동기화"
date: 2026-12-02T20:00:00+09:00
weight: 6
chapter: "6편"
description: "Tailscale 원격 공유 원리부터 맥 Orca ADE + Lima orcad, Go 단일 바이너리 dok3orchestrator SSH MCP 브릿지, codex WebSocket 오류 해결, GitHub/GitLab 비공개 이중 동기화와 GPG 서명, 워크스페이스·스킬·데이터 분리 전략까지 스터디북으로 정리합니다."
tags: ["Orchestration", "Orca", "MCP", "dok3orchestrator", "Tailscale", "GitLab", "GPG"]
series: ["Lima + Rocky Linux 9.8 로컬 개발환경 & 셀프호스팅 구축기"]
---

로컬에 Lima Rocky Linux 9.8 VM과 로컬 LLM 게이트웨이(`:4000` → Mac Metal `:8080`)까지 띄웠다면, 다음 단계는 **맥을 관제석(ADE + 메인 오케스트레이터)으로 두고, 리눅스 VM 안에서 여러 AI 코딩 에이전트를 격리·병렬로 지휘하는 체계**를 만드는 것입니다.

이 스터디북은 오늘 실제로 구축하고 트러블슈팅까지 겪어 검증한 **원격 공유 → 멀티 에이전트 오케스트레이션 → 저장소 거버넌스** 전 과정을 한 장의 실전 지도로 정리합니다.

> **30초 핵심 요약 (TL;DR)**
> - **원격 파일 공유**: SMB(445)는 절대 인터넷에 직접 포트포워딩하지 않는다. **Tailscale VPN** 터널 위에서 주고받기 위주면 `SMB`, 양쪽 오프라인 동기화가 필요하면 `Syncthing`.
> - **오케스트레이션 두 축**: 눈으로 터미널·Diff를 보며 감시할 땐 **Orca (ADE + 원격 `orcad`)**, 가볍게 MCP 툴로 헤드리스 위임할 땐 **`dok3orchestrator` (Go 단일 바이너리 + SSH MCP 브릿지)**.
> - **실전 트러블슈팅**: 로컬 `llm-gateway` 뒤에서 `codex exec`가 `Responses WebSocket` 오류를 낼 땐 `wire_api = "responses"`, `supports_websockets = false`로 HTTP SSE 모드로 전환한다.
> - **저장소 거버넌스**: `gitea.com` 무료 상한(5개)과 `Codeberg` FOSS 전용 정책 대신 **GitHub + GitLab 무제한 비공개 이중 백업(`sync-repos.sh`) + `ed25519` GPG 커밋 서명**으로 통일하고, 워크스페이스는 **레포 · 스킬(51개) · `data/` 격리** 3층으로 나눈다.

---

## 1. Tailscale 기반 원격 파일 공유: 주고받기 vs 동기화

두 PC(예: Mac + Windows/Linux)가 특정 폴더를 클라우드처럼 다룰 때 가장 먼저 구분해야 할 기준은 **"파일을 한쪽에만 둘 것인가(주고받기), 양쪽에 복사본을 유지할 것인가(동기화)"**입니다.

| 목적 | 추천 구성 | 원리 및 특징 | 주의사항 |
| :--- | :--- | :--- | :--- |
| **주고받기 위주** (네트워크 드라이브) | **macOS SMB + Tailscale** | 호스트 맥에 파일 저장, 상대 PC에서 `\\100.x.x.x` / `smb://100.x.x.x`로 직접 열기 | 445 포트 직접 개방 절대 금지 · 맥 잠자기 방지 필요 |
| **양쪽 실시간 동기화** | **Syncthing + Tailscale** | 양쪽 디스크에 로컬 사본 유지, `tcp://100.x.x.x:22000`으로 P2P 직결 | 오프라인 작업 가능 · 연결 복구 시 자동 병합 |
| **변경분 수동/예약 백업** | **rsync over Tailscale SSH** | 델타(변경분)만 초고속 단방향 전송 | 스크립트·크론 자동화에 최적 |

---

## 2. Mac ADE(Orca) + Lima Rocky 9.8 격리 아키텍처

목표는 **"눈으로 보는 화면(ADE)과 메인 지휘(AGY)는 맥에서, 위험할 수 있는 실제 코드 실행·빌드·워커 에이전트는 전부 Lima `rocky9` VM 안에서 격리"**하는 것입니다.

```text
[맥 호스트 (macOS)]
  ├─ 메인 오케스트레이터: AGY CLI (이 창에서 지시·취합)
  ├─ 관제 UI (ADE):      Orca Desktop App (Diff / 터미널 모니터링)
  └─ SSH 설정:           ~/.ssh/config  ──▶  Include ~/.lima/*/ssh.config
                                                  │
                              SSH 터널 (ws://127.0.0.1:60867 → :6768)
                                                  ▼
[Lima VM: rocky9 (aarch64 · 12 vCPU · 32 GiB RAM)]
  ├─ orcad (맥 Orca가 SSH로 자동 배포·관리하는 경량 헤드리스 데몬)
  ├─ 워커 에이전트: pi, codex, opencode
  ├─ LLM Gateway:  127.0.0.1:4000 ──▶ http://host.lima.internal:8080 (Mac Metal)
  └─ 격리 저장소:  ~/workspace/* (호스트 virtiofs 대신 VM 내부 디스크 사용)
```

### 핵심 세팅 명령어와 실전 팁
1. **Orca 설치 (Homebrew 주의점)**: 그냥 `orca`가 아니라 전체 cask 경로를 지정해야 Plotly Orca가 아닌 Agent IDE가 깔립니다.
   ```bash
   brew install --cask stablyai/orca/orca
   ```
2. **Lima SSH 자동 노출 (`~/.ssh/config` 최상단)**:
   ```sshconfig
   Include ~/.lima/*/ssh.config
   ```
   - `Include`는 반드시 다른 `Host` 블록 **위**에 있어야 전역 적용됩니다.
   - GUI 앱의 `+` 프로젝트 추가 팝업에서 SSH 승격 호스트(`lima-rocky9`)가 회색 비활성화되는 버그가 있을 때는 CLI 한 줄로 우회 등록하면 사이드바에 즉시 나타납니다:
     ```bash
     orca repo add --environment lima-rocky9 --path /home/oyr.guest --kind folder --json
     ```
3. **Orca 오케스트레이션의 작동 원리 (PTY + 훅 + Wakeup)**:
   - `orca orchestration worker-start --on lima-rocky9 ...`는 `rocky9`의 `orcad`가 가상 터미널(PTY)을 열어 워커를 띄우고 규칙서(Preamble)를 주입합니다.
   - 평소에는 침묵하다가 **`worker_done` / `question` / `escalation`** 3가지 이벤트가 발생할 때만 에이전트 훅·CLI가 우편함에 넣고, Orca가 메인 코디네이터 입력창에 짧은 깨우기(Wakeup) 한 줄을 주입해 자동 보고합니다.

---

## 3. `dok3orchestrator` Go 단일 바이너리 SSH MCP 브릿지

GUI 터미널 래핑(Orca)과 달리, **`dok3orchestrator`**는 각 에이전트의 네이티브 헤드리스 프로토콜(`pi -p --mode json`, `codex exec --json`, `claude -p --output-format json`, `acp`)을 직접 호출하는 Go 오케스트레이터입니다.

### Orca vs `dok3orchestrator` 비교표

| 구분 | **Orca 오케스트레이션** | **`dok3orchestrator` MCP** |
| :--- | :--- | :--- |
| **실행 형태** | Electron GUI(ADE) + 원격 `orcad` PTY | Go 단일 바이너리 + MCP stdio / A2A HTTP |
| **워커 호출** | 가상 터미널(PTY) 생성 + TUI 입력 주입 | 헤드리스 JSON/ACP 네이티브 직접 실행 |
| **상태 저장** | Orca 런타임 DB + 이벤트 Wakeup | `~/.local/share/dok3orchestrator/a2a_board.json` (`flock` 락) |
| **병렬 격리** | `--worktree new-child / new-top-level` | `a2a_delegate_group` (동일 커밋 기반 독립 Worktree 자동 생성) |
| **최적 용도** | 터미널을 눈으로 직접 보며 대화·개입할 때 | 맥 AGY가 MCP 툴로 경량·자동 분업/파이프라인 돌릴 때 |

### 맥 AGY ↔ `rocky9` SSH MCP 브릿지 구성
```bash
# ~/.local/bin/rocky9-dok3-mcp (chmod +x)
#!/usr/bin/env bash
set -euo pipefail
exec ssh -q -o LogLevel=ERROR lima-rocky9 \
  'export PATH="$HOME/.local/bin:$HOME/.opencode/bin:/usr/local/go/bin:$PATH"; export A2A_AGENT_ID=agy; cd /home/oyr.guest/workspace && exec "$HOME/.local/bin/dok3orchestrator" mcp'
```
```bash
# 맥 AGY에 원격 MCP 서버 등록
agy mcp add dok3orchestrator-rocky9 -- ~/.local/bin/rocky9-dok3-mcp
```
- `ssh -q -o LogLevel=ERROR`가 핵심입니다. SSH 배너나 경고 문구가 stdout에 1바이트라도 섞이면 MCP JSON-RPC 스트림이 즉시 깨집니다.
- 동적 에이전트(`pi`)는 `rocky9`의 `~/.local/share/dok3orchestrator/agents.json`에 등록해 `a2a_discover_agents` → `a2a_coordinator_lease` → `a2a_delegate_to_agent` → `a2a_task_status` 4단계 루프로 지휘합니다.

---

## 4. 오늘 겪은 실전 트러블슈팅 3선

| 증상 | 근본 원인 | 해결 방법 |
| :--- | :--- | :--- |
| `codex exec`: `failed to connect to Responses WebSocket` | `codex` 기본 설정이 OpenAI WebSocket 엔드포인트로 연결 시도 | `~/.codex/config.toml`을 로컬 `llm-gateway(:4000)` + `wire_api = "responses"`, `supports_websockets = false`로 전환 → `CODEX_OK` 통과 |
| 장문 생성 중 `300008ms`에 `stream interrupted: context deadline exceeded` | `llm-gateway/routes.json`의 `mac-llama.timeout_sec`이 `300`(5분)으로 설정됨 | `timeout_sec`을 `900`으로 상향 (`routes.json` 1초 무중단 핫리로드로 재시작 없이 즉시 반영) |
| 단일 GPU(`MODELS_MAX=1`)에서 `pi` 2개 이상 동시 투입 시 대기 지연 | Mac Metal `llama-server` 1슬롯을 모든 로컬 워커가 공유 | 로컬 워커(`pi`)는 1개씩, 진정한 병렬 가속은 로컬 + 클라우드 백엔드 혼합 또는 슬롯 분리 설계 |

---

## 5. 저장소 거버넌스: 이중 비공개 백업 · GPG 서명 · 3층 분류

로컬 Podman 컨테이너(`gitea`, `forgejo`, `pg`)를 상시 유지하는 부담을 줄이고, 클라우드 비공개 레포 이중 백업으로 전환하면서 검증한 플랫폼별 현실 정책입니다.

| 호스팅 서비스 | 무료 비공개 레포 | 실전 판정 |
| :--- | :--- | :--- |
| **`gitea.com`** | 최대 **5개 상한** (`403 maximum limit`) | 소규모 테스트 외엔 부족 |
| **`Codeberg.org`** (Forgejo 공식) | 오픈소스(FOSS) 전용 · 비공개 합산 **100 MiB 제한** | 개인 비공개 백업 약관상 불가 |
| **`GitHub.com`** | **개수 무제한** | 주 저장소(`origin`)로 최적 ✅ |
| **`GitLab.com`** | **개수 무제한** (레포당 10 GiB) | 이중 백업(`gitlab`)으로 최적 ✅ |

### 적용한 거버넌스 표준
1. **일괄 이중 동기화 (`~/workspace/sync-repos.sh`)**:
   - `llm-gateway`, `oyr.io`, `rocky98-devkit` (`bundles/` 62GB·`trivy-cache/` 3.3GB `.gitignore` 차단), `skills`, `dok3orchestrator-private`, `symbolic-agent-hub` 6개 핵심 레포를 `./sync-repos.sh push` 한 번으로 GitHub + GitLab 동시 푸시.
   - 인증 토큰은 전부 `rocky9` 내부(`~/.config/gh/hosts.yml`, `~/.config/gitlab/git-credentials` `chmod 600`)에 격리 저장.
2. **GPG 커밋 서명 (`ed25519`)**:
   - `gpg --quick-generate-key`로 서명 키 생성 후 `commit.gpgsign = true`, `tag.gpgsign = true` 적용, GitLab 공개키 API 등록 완료.
3. **워크스페이스 3층 분류 원칙**:
   - **코드/서비스 레포**: `~/workspace/<repo>` (Git 추적, 10MB 초과 파일 원천 차단)
   - **글로벌 스킬 (`~/workspace/skills/skills/`)**: 기존 `dok3-*` 37개 + PC export 13개 + 신규 `dok3-orchestrator-tui` 1개 = **총 51개 스킬** 통합 관리
   - **데이터 (`~/workspace/data/`)**: `ai-config-ssot`, `agent-sessions`, `drop-archives`는 Git 레포와 **완전 격리**

---

## 핵심 복습 체크리스트
- [ ] 외부 SMB 접속 시 445 포트 포워딩 대신 Tailscale VPN 터널을 쓰는 이유를 설명할 수 있는가?
- [ ] Orca(PTY·GUI)와 `dok3orchestrator`(헤드리스 MCP/JSON)의 차이와 선택 기준을 구분할 수 있는가?
- [ ] SSH MCP 브릿지 스크립트에 `-q -o LogLevel=ERROR`가 필수인 이유를 이해했는가?
- [ ] `~/workspace/sync-repos.sh status` / `push`로 6개 비공개 레포의 GitHub·GitLab 이중 동기화를 검증했는가?
