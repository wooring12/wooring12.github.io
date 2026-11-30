---
title: "[2편] Rocky Linux 9.8에 스킬 레포 내려받고 37개 스킬 단독 개발 충분성 검증하기"
date: 2026-11-30T14:45:00+09:00
weight: 2
chapter: "2 / 5편"
description: "dnf로 Git을 설치해 LeeYudok/skills를 클론하고, Rocky 9.8 기본 환경에서 발생한 테스트 실패를 '환경 미구성 vs RHEL 9 호환성 vs P0 코드 결함' 3층위로 해부합니다."
tags: ["Git", "Skills", "RockyLinux", "Python", "SQLite", "Audit"]
series: ["Lima + Rocky Linux 9.8 로컬 개발환경 & 셀프호스팅 구축기"]
---

1편에서 띄운 Rocky Linux 9.8 VM은 최소 클라우드 이미지 기반이라 `git`조차 설치되어 있지 않습니다. 이번 편에서는 에이전트 스킬 단일 원본(SSOT)[^ssot] 저장소인 `LeeYudok/skills`를 내려받고, **"개발자가 각 스킬만 보고 실무 개발을 끝까지 완수할 수 있는가?"**라는 기준으로 37개 스킬 전체를 검증한 과정을 정리합니다.

---

## 1. `dnf`로 Git 설치하고 저장소 클론하기

Rocky Linux 9 계열의 기본 패키지 관리자인 `dnf`[^dnf]로 `git`[^git]을 설치하고, 쓰기 가능한 네이티브 홈(`/home/oyr.guest`) 아래에 저장소를 클론[^clone]합니다.

```bash
limactl shell rocky9 -- bash -lc '
  sudo dnf install -y git
  git clone https://github.com/LeeYudok/skills.git "$HOME/workspace/skills"
  git --no-pager -C "$HOME/workspace/skills" log -1 --oneline
'
```

클론된 저장소(`main` 브랜치[^branch] 커밋[^commit] `78551e5`)는 총 **37개 스킬**로 구성되어 있습니다.

| 그룹 (`skills.yaml`) | 개수 | 역할 |
|---|---:|---|
| `common` | 21 | 기본 설치 대상 (언어·DB·프론트·기획·문서·보안) |
| `personal` | 12 | 개인/사내 환경 옵트인(`--personal`) 대상 (오케스트레이터·Git·블로그·녹음 등) |
| `scaffold` | 4 | 프로젝트 템플릿 설치 전용 (`dok3-grill-me`, `dok3-review`, `dok3-security-precheck`, `dok3-status`) |

설치 스크립트(`scripts/install-skills.sh`)는 이 원본 폴더를 Claude Code, Codex, Antigravity, Pi, OpenCode, Hermes 등 여러 에이전트 런타임 경로에 심링크[^symlink]로 연결하는 구조입니다.

---

## 2. 베이스라인 테스트 실행: 무엇이 왜 깨졌는가?

먼저 저장소의 매니페스트 검사와 각 스킬별 Python `unittest`[^unittest]를 돌려 보았습니다.

```bash
cd ~/workspace/skills
python3 -m unittest tests/test_skills_manifest.py
bash scripts/check-agents-yaml.sh

# 37개 스킬별 테스트 베이스라인
for d in skills/*/; do
  name=$(basename "$d")
  if compgen -G "$d/tests/test_*.py" >/dev/null 2>&1; then
    echo "=== $name ==="
    PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s "$d/tests" -t "$d/tests"
  fi
done
```

처음 결과를 보면 `dok3-writer-kr`(68건 실패·2건 에러), `dok3-visual-brief`(1건 에러), `dok3-sqlite`(2건 실패)가 실패하고 6개 스킬이 대량 스킵됩니다. 여기서 중요한 질문이 하나 나옵니다.

> **"실패와 스킵이 전부 환경 구성이 안 돼서 그런 걸까, 아니면 스킬 자체에 버그가 있는 걸까?"**

에러 트레이스백과 코드를 직접 뜯어본 결과, 원인은 정확히 **3가지 층위**로 나뉘었습니다.

### 층위 A — 순수 환경·런타임 미구성 및 Opt-in[^optin]

| 스킬 | 현상 | 원인 |
|---|---|---|
| `dok3-writer-kr` | 68 Fail / 2 Error | Go 1.22+ 미설치로 내장 Go 바이너리(`check-writing`) 빌드 실패 |
| `dok3-go`, `dok3-blueprint` | 전량/대량 Skip | `go`, `bun`/`node` 런타임 미설치 |
| `dok3-typescript`, `dok3-react` | 전량 Skip | `npm install`이 필요한 CI 전용 opt-in 변수(`YD_TS_VERIFY=1` 등) 미설정 |
| `dok3-pg`, `dok3-oracle` | 대량 Skip | 실제 PostgreSQL/Oracle DB 접속 변수(`YD_PG_PSQL` 등) 미설정 |

### 층위 B — Rocky Linux 9.8(RHEL 9) 기본 패키지 버전 호환성

최신 macOS나 Ubuntu 24.04에서는 넘어가지만, **기업용 리눅스(Rocky 9.8: Python 3.9.25, SQLite[^sqlite] 3.34.1)**에서 즉시 드러난 호환성 결함입니다.

1. **`dok3-visual-brief` (`scripts/build_brief.py:77`)**: f-string 내부에 역슬래시(`\"`)를 쓰는 **Python 3.12+ 문법(PEP 701[^pep701])**을 사용해 Python 3.9에서 `SyntaxError`로 import 단계부터 29개 테스트가 전멸했습니다.
2. **`dok3-sqlite` (`scripts/verify_sqlite_claims.py:327`)**: 실제 인덱스 동작은 정상인데, SQLite 3.34.1의 `EXPLAIN QUERY PLAN`[^eqp] 출력(`SCAN TABLE m`)이 SQLite 3.36+ 포맷(`SCAN m`)만 가정한 문자열 비교(`"SCAN m" in o["by_s"]`)에 걸려 실패했습니다.
3. **`dok3-writer-kr` / `dok3-handoff`**: Python 3.11+ 표준 라이브러리[^stdlib]인 `tomllib`을 무조건 `import`하거나, Rocky 9에 기본 설치되지 않은 `lsof`·macOS 전용 `avfoundation`을 가정했습니다.

### 층위 C — 환경과 완전히 무관한 스킬 자체 P0[^priority] 결함

테스트가 **전부 통과(`OK`)한 스킬에서도** 7개 도메인 병렬 서브에이전트[^subagent]로 코드를 전수 열독하고 재현해 보니 치명적 결함이 다수 발견되었습니다.

| 대상 | 검증된 P0 결함 (실증 확인) |
|---|---|
| `dok3-sdlc-orchestrator` | 보안 게이트 실패→재구현 루프 시 `check_stage_evidence.py:122` `--verify-files`가 **과거 실패 엔트리의 해시까지 현재 파일과 대조해 구조적으로 무조건 실패**(`test_stage_evidence.py:55`가 `verify_files()`를 부르지 않아 은폐) |
| `scripts/install-skills.sh` | 옵션 파싱(179행) **이전**에 `.skills-dist/`를 무조건 삭제·재생성 → `--personal` 설치 후 `--help`만 실행해도 personal 심링크 12개가 일괄 파손 |
| `scripts/run-skill-tests.sh` | 16행의 글롭이 3번 복제되어 전체 테스트를 3배 중복 실행 (29개→87회) |
| `dok3-nextjs` | `serve_and_check.py:125,167`에서 dev 서버 타임아웃 시 `stop()` 전에 `stdout.read()`를 호출해 영구 무한 행(hang) 발생 |
| `dok3-agents-mem` · `dok3-handoff` | 시크릿[^secret] 스캐너가 JSON/YAML 따옴표 키(`{"password": "..."}`)와 `sk-ant-`/`sk-proj-` 키를 탐지하지 못하고 통과시킴 |
| `dok3-git-sync` | `fetch=fail`/`pull=fail`·브랜치 불일치에도 `판정: 같음` 반환; `union_sync.py` 하위 폴더 경로 탈출 및 `0o644` 강제 권한 파괴 |
| `dok3-oracle` | `WHENEVER SQLERROR EXIT SQL.SQLCODE`는 POSIX 8비트 절삭(`% 256`) 때문에 `ORA-01024`/`ORA-01536`이 종료코드 `0`으로 CI/CD[^cicd]를 통과함 |

---

## 3. 감사 결과 요약과 보고서 저장

37개 스킬의 단독 개발 충분성 판정 결과는 다음과 같이 집계되었고, 모든 파일:라인 근거와 Wave 1~4 고도화 로드맵을 `/home/oyr.guest/workspace/skills/SKILL_AUDIT_REPORT.md`(총 16개 테이블)에 기록했습니다.

| 판정 | 개수 | 대표 특징 |
|---|---:|---|
| **충분** | 0 | 현 시점 단독 무결함 기준 완전 충족 없음 (상위 8종은 P0 1~3건 해소 시 진입 가능) |
| **조건부 충분** | 16 | `dok3-mobile-web-planner`, `dok3-nextjs`, `dok3-frontend-build`, `dok3-doksam-ui`, `dok3-cve-check` 등 |
| **부분 충분** | 16 | `dok3-go`, `dok3-react`, `dok3-db`, `dok3-oracle`, `dok3-sqlite`, `dok3-sdlc-orchestrator` 등 |
| **불충분** | 5 | `dok3-typescript`(39줄·예시 0), `dok3-system-architecture-diagram`(빈 스텁), `dok3-visual-brief`(Py 3.9 SyntaxError), `dok3-agents-mem`(외부 스크립트 의존+보안 우회), `dok3-review`(미존재 에이전트 100% 의존) |

이처럼 **회귀 테스트[^regression]가 초록불이라도 실제 환경(Rocky 9.8)과 단독 개발자 관점으로 직접 돌려봐야** 진짜 사각지대가 보입니다. 다음 3편에서는 이 Rocky Linux 9.8 서버에 셀프호스팅 Git 포지(Gitea·Forgejo)와 MCP 서버 2종을 구축합니다.

[^ssot]: **SSOT (Single Source of Truth, 단일 진실원천)**: 데이터나 규칙의 원본을 오직 한 곳에만 두고, 나머지 사본·문서·설정은 그 원본에서 동기화하거나 참조하도록 설계하는 아키텍처 원칙입니다.
[^dnf]: **dnf (Dandified YUM)**: Rocky Linux·RHEL 8/9·Fedora 계열의 공식 RPM 패키지 관리자입니다. 의존성을 자동 계산해 소프트웨어를 설치·업데이트·삭제합니다.
[^git]: **Git**: 소스 코드의 변경 이력을 분산 관리하는 표준 버전 관리 시스템(VCS)입니다. 로컬에 전체 이력을 보관하면서 원격 저장소와 브랜치 단위로 협업할 수 있습니다.
[^clone]: **클론 (Clone)**: 원격 Git 저장소의 파일과 전체 커밋 이력을 내 컴퓨터(로컬)로 통째로 복제해 내려받는 명령(`git clone`)입니다.
[^branch]: **브랜치 (Branch)**: 코드의 독립된 작업 갈래입니다. 기본 브랜치(`main`)를 건드리지 않고 새 기능이나 버그 수정 브랜치를 따서 작업한 뒤 병합(merge)합니다.
[^commit]: **커밋 (Commit)**: 파일 변경 내역을 하나의 의미 있는 스냅샷으로 기록하고 고유 해시(예: `78551e5`)를 부여하는 Git의 최소 저장 단위입니다.
[^symlink]: **심링크 (Symbolic Link)**: 실제 파일을 복사하지 않고 원본 파일이나 폴더의 경로만 가리키는 바로가기 파일입니다. 원본을 한 번 고치면 연결된 모든 위치에 즉시 반영됩니다.
[^unittest]: **unittest**: Python 표준 라이브러리에 기본 내장된 단위 테스트 프레임워크입니다. 별도의 `pytest` 설치 없이 `python3 -m unittest discover`만으로 테스트를 실행할 수 있습니다.
[^optin]: **Opt-in (옵트인)**: 기본값으로는 꺼져 있고, 사용자가 명시적으로 환경변수나 플래그를 켜서 동의했을 때만 활성화되는 동작 방식입니다.
[^sqlite]: **SQLite**: 별도 서버 프로세스 없이 단일 파일(`.db`)만으로 동작하는 경량 내장형 관계형 데이터베이스(RDBMS)입니다. Python 표준 라이브러리 `sqlite3`에 내장되어 있습니다.
[^pep701]: **PEP 701**: Python 3.12에서 도입된 f-string 문법 개선 제안입니다. f-string 중괄호 `{...}` 안에서 따옴표 중첩과 백슬래시(`\`) 사용을 허용하지만, Python 3.9~3.11에서는 문법 오류(`SyntaxError`)가 발생합니다.
[^eqp]: **EXPLAIN QUERY PLAN**: SQLite가 특정 SQL 쿼리를 실행할 때 인덱스를 타는지(`SEARCH`) 테이블 전체를 훑는지(`SCAN`) 실행 계획을 출력하는 진단 명령입니다.
[^stdlib]: **표준 라이브러리 (Standard Library, stdlib)**: 언어 런타임을 설치하면 추가 패키지 다운로드(`pip`/`npm`) 없이 기본 제공되는 내장 모듈 묶음입니다. 폐쇄망 환경에서 이식성이 매우 높습니다.
[^priority]: **P0 / P1 / P2 우선순위**: 이슈·결함의 긴급도 등급입니다. `P0`는 즉시 수정해야 할 치명적 장애·보안 결함, `P1`은 높은 가치의 기능·품질 보강, `P2`는 개선·편의성(DX) 항목을 뜻합니다.
[^subagent]: **서브에이전트 (Subagent)**: 메인 AI 에이전트가 큰 작업을 영역별로 나누어 독립된 컨텍스트에서 병렬로 실행하도록 위임하는 하위 에이전트입니다.
[^secret]: **시크릿 (Secret)**: API 토큰, 비밀번호, 개인키(PEM), OAuth 자격증명 등 외부에 유출되면 시스템 침해로 직결되는 민감한 인증 정보입니다.
[^cicd]: **CI/CD (지속적 통합 / 지속적 배포)**: 코드가 푸시될 때마다 자동으로 빌드·테스트(CI)를 돌리고 검증된 산출물을 서버에 자동 반영(CD)하는 파이프라인 체계입니다.
[^regression]: **회귀 테스트 (Regression Test)**: 과거에 고쳤던 버그나 기존 정상 기능이 새로운 코드 수정 때문에 다시 깨지지 않았는지 반복 검증하는 자동화 테스트입니다.
