---
title: "[3편] Gitea·Forgejo와 MCP 서버(gitea-mcp·forgejo-mcp) 공식 바이너리 설치 및 systemd 운영"
date: 2026-11-30T15:10:00+09:00
weight: 3
chapter: "3 / 5편"
description: "Rocky Linux 9.8 (aarch64, SELinux Enforcing)에 Gitea·Forgejo와 각각의 공식 MCP 서버 4종을 SHA-256 검증 후 설치하고 포트 충돌 없이 systemd로 동시 운영합니다."
tags: ["Gitea", "Forgejo", "MCP", "systemd", "SELinux", "RockyLinux"]
series: ["Lima + Rocky Linux 9.8 로컬 개발환경 & 셀프호스팅 구축기"]
---

로컬이나 폐쇄망에서 GitHub 없이 코드를 관리하고 AI 에이전트가 이슈·PR·저장소를 직접 다루게 하려면 **셀프호스팅 Git 포지[^git-forge]**와 **MCP[^mcp] 서버** 조합이 강력합니다. 이번 편에서는 **Gitea[^gitea] + `gitea-mcp`**와 커뮤니티 포크[^fork]인 **Forgejo[^forgejo] + `forgejo-mcp`** 두 세트를 모두 Rocky Linux 9.8에 깔끔하게 설치해 동시 운영합니다.

---

## 1. 설치 대상과 포트 설계

두 서버가 같은 리눅스 머신에서 충돌 없이 동시에 뜨도록 HTTP 포트와 내장 SSH 포트를 분리했습니다.

| 구성요소 | 설치 버전 | 공식 업스트림 | HTTP 포트 | 내장 SSH 포트 | 설치 경로 |
|---|---|---|---:|---:|---|
| **Gitea** | `v28.4.0` | `github.com/go-gitea/gitea` | `3000` | `2222` | `/usr/local/bin/gitea` |
| **gitea-mcp** | `v1.13.0` | `gitea.com/gitea/gitea-mcp` | `stdio` / 선택 HTTP | — | `/usr/local/bin/gitea-mcp` |
| **Forgejo** | `v17.0.2` | `code.forgejo.org/forgejo/forgejo` | `3001` | `2223` | `/usr/local/bin/forgejo` |
| **forgejo-mcp** | `v3.6.0` | `git.b4mad.industries/agentic-forges/forgejo-mcp` | `stdio` / 선택 HTTP | — | `/usr/local/bin/forgejo-mcp` |

---

## 2. 공식 `linux/arm64` 바이너리 다운로드 및 SHA-256 검증

Rocky 9.8 VM이 `aarch64`이므로 4종 모두 공식 릴리즈의 `linux-arm64` 바이너리[^binary]와 체크섬[^checksum] 파일을 내려받아 무결성을 검증한 뒤 `/usr/local/bin`에 배치합니다.

```bash
mkdir -p /tmp/forge-install && cd /tmp/forge-install

# Gitea v28.4.0
curl -fsSL -o gitea-28.4.0-linux-arm64.xz \
  https://github.com/go-gitea/gitea/releases/download/v28.4.0/gitea-28.4.0-linux-arm64.xz
curl -fsSL -o gitea-28.4.0-linux-arm64.xz.sha256 \
  https://github.com/go-gitea/gitea/releases/download/v28.4.0/gitea-28.4.0-linux-arm64.xz.sha256
sha256sum -c gitea-28.4.0-linux-arm64.xz.sha256

# gitea-mcp v1.13.0
curl -fsSL -o gitea-mcp_Linux_arm64.tar.gz \
  https://gitea.com/gitea/gitea-mcp/releases/download/v1.13.0/gitea-mcp_Linux_arm64.tar.gz
curl -fsSL -o gitea-mcp_1.13.0_checksums.txt \
  https://gitea.com/gitea/gitea-mcp/releases/download/v1.13.0/gitea-mcp_1.13.0_checksums.txt
grep "gitea-mcp_Linux_arm64.tar.gz$" gitea-mcp_1.13.0_checksums.txt | sha256sum -c -

# Forgejo v17.0.2
curl -fsSL -o forgejo-17.0.2-linux-arm64.xz \
  https://code.forgejo.org/forgejo/forgejo/releases/download/v17.0.2/forgejo-17.0.2-linux-arm64.xz
curl -fsSL -o forgejo-17.0.2-linux-arm64.xz.sha256 \
  https://code.forgejo.org/forgejo/forgejo/releases/download/v17.0.2/forgejo-17.0.2-linux-arm64.xz.sha256
sha256sum -c forgejo-17.0.2-linux-arm64.xz.sha256

# forgejo-mcp v3.6.0
curl -fsSL -o forgejo-mcp_3.6.0_linux_arm64.tar.gz \
  https://git.b4mad.industries/agentic-forges/forgejo-mcp/releases/download/v3.6.0/forgejo-mcp_3.6.0_linux_arm64.tar.gz
curl -fsSL -o forgejo-mcp_3.6.0_checksums.txt \
  https://git.b4mad.industries/agentic-forges/forgejo-mcp/releases/download/v3.6.0/forgejo-mcp_3.6.0_checksums.txt
grep "forgejo-mcp_3.6.0_linux_arm64.tar.gz$" forgejo-mcp_3.6.0_checksums.txt | sha256sum -c -
```

### SELinux `Enforcing` 환경의 핵심: `restorecon`

Rocky Linux 9.8은 기본으로 SELinux가 `Enforcing`[^enforcing] 모드입니다. `/tmp`에서 압축을 풀어 `/usr/local/bin`으로 복사하면 파일의 보안 레이블이 임시 파일 컨텍스트로 남아 `systemd` 실행이 거부될 수 있으므로 반드시 `restorecon`[^restorecon]으로 `bin_t` 레이블을 복원해야 합니다.

```bash
xz -dkf gitea-28.4.0-linux-arm64.xz forgejo-17.0.2-linux-arm64.xz
tar -xzf gitea-mcp_Linux_arm64.tar.gz
tar -xzf forgejo-mcp_3.6.0_linux_arm64.tar.gz

sudo install -m 0755 -o root -g root gitea-28.4.0-linux-arm64 /usr/local/bin/gitea
sudo install -m 0755 -o root -g root forgejo-17.0.2-linux-arm64 /usr/local/bin/forgejo
sudo install -m 0755 -o root -g root gitea-mcp /usr/local/bin/gitea-mcp
sudo install -m 0755 -o root -g root forgejo-mcp_3.6.0_linux_arm64/forgejo-mcp /usr/local/bin/forgejo-mcp

sudo restorecon -v /usr/local/bin/{gitea,forgejo,gitea-mcp,forgejo-mcp}
```

권한 `0755`[^perm]와 `system_u:object_r:bin_t:s0` 레이블이 모두 정상 적용됩니다.

---

## 3. 전용 시스템 계정, `app.ini`, systemd 서비스 구성

보안상 웹 서버 프로세스를 `root`나 개인 계정으로 돌리지 않고, 전용 시스템 계정[^sysuser](`gitea`, `forgejo`)을 분리합니다.

```bash
sudo useradd --system --shell /bin/bash --home-dir /var/lib/gitea --create-home gitea
sudo useradd --system --shell /bin/bash --home-dir /var/lib/forgejo --create-home forgejo

sudo mkdir -p /var/lib/gitea/{custom,data,log} /etc/gitea
sudo chown -R gitea:gitea /var/lib/gitea && sudo chmod -R 750 /var/lib/gitea
sudo chown root:gitea /etc/gitea && sudo chmod 750 /etc/gitea
```

`app.ini`에 들어가는 암호화 키(`SECRET_KEY`[^secret-key], `INTERNAL_TOKEN`, `JWT_SECRET`[^jwt])는 바이너리 내장 생성기로 무작위 발급하고, 데이터베이스는 외부 DB 없이 바로 동작하는 **SQLite3**[^sqlite3]와 **LFS**[^lfs]를 활성화합니다.

```ini
# /etc/gitea/app.ini 핵심 발췌 (Forgejo는 포트 3001 / SSH 2223 / /var/lib/forgejo 사용)
[database]
DB_TYPE = sqlite3
PATH = /var/lib/gitea/data/gitea.db

[server]
HTTP_ADDR = 0.0.0.0
HTTP_PORT = 3000
ROOT_URL = http://localhost:3000/
START_SSH_SERVER = true
SSH_LISTEN_PORT = 2222
LFS_START_SERVER = true
OFFLINE_MODE = true

[security]
INSTALL_LOCK = true
```

이어서 `systemd` 유닛 파일[^unit-file] (`/etc/systemd/system/gitea.service`, `forgejo.service`)을 작성하고 `restorecon` 후 부팅 자동 실행과 함께 기동합니다.

```ini
[Unit]
Description=Gitea (Git with a cup of tea)
After=network.target

[Service]
Type=simple
User=gitea
Group=gitea
WorkingDirectory=/var/lib/gitea
ExecStart=/usr/local/bin/gitea web --config /etc/gitea/app.ini
Restart=always
RestartSec=3s
Environment=USER=gitea HOME=/var/lib/gitea GITEA_WORK_DIR=/var/lib/gitea

[Install]
WantedBy=multi-user.target
```

```bash
sudo restorecon -R /var/lib/gitea /etc/gitea /var/lib/forgejo /etc/forgejo \
  /etc/systemd/system/{gitea,forgejo}.service
sudo systemctl daemon-reload
sudo systemctl enable --now gitea.service forgejo.service
```

---

## 4. Rocky Linux에서 만난 실전 팁: `sudo`의 `secure_path`

관리자 계정을 만들기 위해 `sudo -u gitea gitea admin ...`을 실행하면 Rocky Linux에서는 `sudo: gitea: command not found`가 발생합니다. RHEL/Rocky의 `/etc/sudoers` 기본 `secure_path`[^secure-path]에 `/usr/local/bin`이 빠져 있기 때문입니다. 아래와 같이 절대 경로를 명시하면 깔끔하게 해결됩니다.

```bash
sudo -u gitea env GITEA_WORK_DIR=/var/lib/gitea /usr/local/bin/gitea \
  admin user create --config /etc/gitea/app.ini \
  --admin --username oyr --password '<강한비밀번호>' --email oyr@localhost.local
```

---

## 5. HTTP API 및 MCP `stdio` 핸드셰이크 검증

VM 내부뿐 아니라 macOS 호스트에서도 Lima 포트 포워딩을 통해 양쪽 API가 즉시 응답합니다.

```bash
curl -fsS http://127.0.0.1:3000/api/v1/version
# {"version":"28.4.0"}

curl -fsS http://127.0.0.1:3001/api/v1/version
# {"version":"17.0.2+gitea-1.22.0"}
```

마지막으로 두 MCP 서버에 `stdio`[^stdio]로 JSON-RPC[^jsonrpc] `initialize` 요청을 보내 도구 등록과 연결까지 검증했습니다. 실제 AI 클라이언트(Codex·Pi·Claude Code 등)에 연결할 때는 웹 UI나 CLI에서 발급한 PAT[^pat]를 주입합니다.

```bash
# gitea-mcp 실행 예시
GITEA_HOST="http://127.0.0.1:3000" GITEA_ACCESS_TOKEN="<토큰>" gitea-mcp -t stdio

# forgejo-mcp 실행 예시
forgejo-mcp -t stdio -url "http://127.0.0.1:3001" -token "<토큰>"
```

이제 내 PC 안의 Rocky Linux 9.8에 Git 포지와 MCP 서버가 모두 가동되었습니다. 마지막 4편에서는 방금 띄운 Gitea에 `.io` 블로그 저장소를 만들고, Hugo로 Velog 스타일 블로그를 구축해 `git push`만으로 자동 배포되게 연결합니다.

[^git-forge]: **Git 포지 (Git Forge)**: 단순 Git 저장소 호스팅을 넘어 웹 코드 뷰어, 이슈 트래커, Pull Request 리뷰, 위키, CI 액션까지 통합 제공하는 협업 플랫폼입니다(예: GitHub, GitLab, Gitea, Forgejo).
[^mcp]: **MCP (Model Context Protocol)**: AI 에이전트가 외부 도구·DB·API(예: Git 저장소, 이슈 트래커)와 표준화된 방식으로 대화할 수 있게 정의한 개방형 프로토콜입니다.
[^gitea]: **Gitea**: Go 언어로 작성되어 메모리 점유가 매우 적고 단일 바이너리로 설치 가능한 경량 셀프호스팅 Git 포지입니다.
[^fork]: **포크 (Fork)**: 기존 오픈소스 프로젝트의 코드를 복제해 독립된 거버넌스·방향성으로 별도 유지·발전시키는 행위 또는 그 결과물입니다.
[^forgejo]: **Forgejo**: Gitea의 상업화 거버넌스 변화에 대응해 커뮤니티(Codeberg 중심)가 포크해 만든 100% 자유·오픈소스 Git 포지입니다. Gitea와 높은 API 호환성을 유지합니다.
[^binary]: **바이너리 (Binary)**: 소스 코드를 특정 OS와 CPU 아키텍처(`linux/arm64`)가 바로 실행할 수 있는 기계어로 컴파일해 둔 실행 파일입니다. Go 바이너리는 외부 런타임 없이 단독 실행되는 장점이 있습니다.
[^checksum]: **체크섬 (Checksum)**: 파일 무결성을 검사하기 위해 공식 배포처가 함께 제공하는 해시 목록(`checksums.txt`, `.sha256`)입니다. `sha256sum -c`로 다운로드 파일과 대조합니다.
[^enforcing]: **Enforcing 모드**: SELinux의 3가지 모드(`Enforcing`, `Permissive`, `Disabled`) 중 가장 엄격한 기본 모드입니다. 정책에 어긋나는 프로세스 동작을 로그로 남길 뿐 아니라 실제로 차단합니다.
[^restorecon]: **restorecon**: 파일이나 디렉터리의 SELinux 보안 컨텍스트(레이블)를 시스템 정책 기본값(`/usr/local/bin`은 `bin_t`)으로 되돌리는 명령어입니다.
[^perm]: **권한 `0755` / `0640` / `0600`**: 유닉스 파일 접근 권한의 8진수 표기입니다. `0755`는 소유자 읽기·쓰기·실행, 나머지 읽기·실행(실행 파일 표준), `0640`은 소유자 쓰기·그룹 읽기(설정 파일), `0600`은 오직 소유자만 읽기·쓰기(비밀번호·토큰 파일)를 의미합니다.
[^sysuser]: **시스템 계정 (System User)**: 사람이 로그인해 쓰는 일반 계정이 아니라 특정 서버 데몬 전용으로 최소 권한만 부여해 만드는 리눅스 계정(`useradd --system`)입니다.
[^secret-key]: **시크릿 키 (SECRET_KEY)**: 서버가 세션 쿠키나 내부 민감 필드를 암호화할 때 사용하는 마스터 키입니다. 절대 외부에 공개하거나 Git에 커밋하면 안 됩니다.
[^jwt]: **JWT (JSON Web Token)**: JSON 페이로드에 전자서명을 붙여 위변조를 검증할 수 있게 만든 토큰 표준입니다. Gitea/Forgejo 내부 OAuth2 및 LFS 인증에 쓰입니다.
[^sqlite3]: **SQLite3**: SQLite 버전 3 엔진입니다. 소규모 팀·개인 셀프호스팅 Gitea/Forgejo는 별도 PostgreSQL/MySQL 없이 SQLite3 단일 파일만으로도 매우 안정적이고 가볍게 돌아갑니다.
[^lfs]: **Git LFS (Large File Storage)**: 이미지·영상·바이너리 같은 대용량 파일을 Git 히스토리에 직접 넣지 않고 별도 포인터로 분리 저장해 저장소 비대화를 막는 확장 기능입니다.
[^unit-file]: **유닛 파일 (Unit File)**: `systemd`가 특정 서비스를 어떤 사용자·작업 경로·실행 명령·재시작 정책으로 관리할지 선언하는 `.service` 설정 파일입니다.
[^secure-path]: **secure_path**: `sudo` 실행 시 악성 바이너리 하이재킹을 막기 위해 `PATH`를 안전한 시스템 경로 목록으로 강제 덮어쓰는 보안 설정입니다. RHEL/Rocky 기본값에는 `/usr/local/bin`이 포함되어 있지 않습니다.
[^stdio]: **stdio (Standard I/O)**: 표준 입력(`stdin`)과 표준 출력(`stdout`) 스트림을 뜻합니다. 로컬 MCP 서버는 네트워크 포트를 열지 않고 부모 프로세스(AI 에이전트)와 `stdio` 파이프로 직접 통신하는 방식이 가장 안전하고 표준적입니다.
[^jsonrpc]: **JSON-RPC**: 요청과 응답을 가벼운 JSON 객체(`{"jsonrpc":"2.0","id":1,"method":"..."}`)로 주고받는 원격 프로시저 호출 규약입니다. MCP의 메시지 전송 형식으로 사용됩니다.
[^pat]: **PAT (Personal Access Token)**: 계정 비밀번호 대신 API·Git CLI·MCP 서버 인증에 사용하는 범위 제한(scope) 토큰입니다. 유출 시 해당 토큰만 즉시 폐기할 수 있어 안전합니다.
