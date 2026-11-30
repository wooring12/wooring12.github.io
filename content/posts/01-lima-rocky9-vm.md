---
title: "[1편] macOS에 Lima VM 설치하고 Rocky Linux 9.8 (aarch64) 개발환경 띄우기"
date: 2026-11-30T14:20:00+09:00
weight: 1
chapter: "1 / 4편"
description: "Apple Silicon macOS에서 Homebrew와 Lima(vz 하이퍼바이저)로 Rocky Linux 9.8 가상머신을 띄우고, 호스트 마운트와 포트 포워딩 구조까지 한 번에 이해합니다."
tags: ["Lima", "RockyLinux", "macOS", "VM", "aarch64"]
series: ["Lima + Rocky Linux 9.8 로컬 개발환경 & 셀프호스팅 구축기"]
---

macOS에서 서버용 리눅스 환경을 연습하거나 실무와 동일한 RHEL[^rhel] 계열 배포판에서 스크립트·서비스를 검증하려면, macOS 자체 셸[^shell]만으로는 한계가 뚜렷합니다. 경로 규칙, 기본 패키지 버전, SELinux[^selinux], `systemd`[^systemd] 동작이 완전히 다르기 때문입니다.

이 시리즈에서는 **macOS 위에 Lima[^lima]로 Rocky Linux[^rocky] 9.8 가상머신(VM)[^vm]을 띄우는 것부터 시작해**, 스킬 저장소 전수 검증, 셀프호스팅 Git 포지(Gitea·Forgejo) + MCP 서버 구축, 그리고 지금 읽고 계신 Velog 스타일 Hugo `.io` 블로그 운영까지의 전 과정을 그대로 기록합니다.

---

## 1. 왜 Lima + Apple VZ 조합인가?

Apple Silicon Mac(M1/M2/M3/M4)에서 리눅스 VM을 띄우는 선택지는 여러 가지가 있지만, CLI 중심 개발환경에서는 **Lima**가 가장 가볍고 투명합니다.

- **네이티브 가상화(`vz`)[^vz]**: 무거운 에뮬레이션 대신 macOS 내장 하이퍼바이저를 직접 써서 부팅과 CPU 성능이 빠릅니다.
- **자동 파일 공유(`virtiofs`)[^virtiofs]**: macOS 홈 디렉터리를 리눅스 안에 자연스럽게 마운트[^mount]합니다.
- **자동 포트 포워딩[^port-forwarding]**: VM 안에서 `3000`, `3001`, `1313` 포트를 열면 macOS 브라우저에서 `http://localhost:3000`으로 바로 접속됩니다.

---

## 2. Homebrew로 Lima 설치하기

macOS 터미널에서 Homebrew[^homebrew]로 `lima`를 설치하고 버전을 확인합니다.

```bash
brew install lima
limactl --version
# limactl version 2.3.0
```

---

## 3. Rocky Linux 9.8 VM 설정 (`lima.yaml`)

이번 실습에서 사용한 `rocky9` 인스턴스의 실제 설정(`~/.lima/rocky9/lima.yaml`)입니다. Rocky Linux 9.8 공식 클라우드 이미지(`qcow2`[^qcow2])와 무결성 검증용 SHA-256 다이제스트[^sha256]를 명시했습니다.

```yaml
minimumLimaVersion: 2.0.0

vmType: "vz"
os: "Linux"
arch: "aarch64"

images:
  - location: "https://dl.rockylinux.org/vault/rocky/9.8/images/aarch64/Rocky-9-GenericCloud-Base-9.8-20260525.0.aarch64.qcow2"
    arch: "aarch64"
    digest: "sha256:24692a444f1f0b8bb95375c38c8b43f8099a115347623691be2c330b40c8a1fe"

cpus: 12
memory: "32GiB"
disk: "200GiB"

mountType: "virtiofs"
mountTypesUnsupported: ["9p"]

mounts:
  - location: "~"
    writable: false
  - location: "/tmp/lima"
    writable: true

containerd:
  system: false
  user: false
```

### 설정 항목 핵심 포인트

| 항목 | 설정값 | 의미 |
|---|---|---|
| `vmType` | `"vz"` | Apple Virtualization.framework 기반 고속 네이티브 가상화 |
| `arch` | `"aarch64"` | Apple Silicon과 동일한 64비트 ARM 아키텍처[^aarch64] |
| `mounts[0]` | `~` (`writable: false`) | macOS 홈 폴더를 읽기 전용[^readonly]으로 연결해 실수로 호스트 파일이 훼손되는 것을 방지 |
| `mounts[1]` | `/tmp/lima` (`writable: true`) | 호스트와 게스트 간 파일을 주고받을 때 쓰는 공유 버퍼 |
| `containerd` | `false` | 불필요한 컨테이너 데몬[^containerd]을 꺼서 순수 Rocky Linux 서버 환경 유지 |

---

## 4. VM 생성·기동 및 상태 확인

작성한 YAML 파일로 `rocky9` 인스턴스를 시작합니다.

```bash
limactl start --name=rocky9 ~/.lima/rocky9/lima.yaml
limactl list
```

정상 기동되면 아래와 같이 실행 상태와 로컬 SSH[^ssh] 포트가 표시됩니다.

```text
NAME      STATUS     SSH                CPUS    MEMORY    DISK      DIR
rocky9    Running    127.0.0.1:57599    12      32GiB     200GiB    ~/.lima/rocky9
```

---

## 5. VM 접속과 꼭 알아야 할 홈 디렉터리 구조

`limactl shell rocky9`로 접속해 OS 버전과 현재 경로를 확인합니다.

```bash
limactl shell rocky9 -- bash -lc '
  cat /etc/os-release | grep -E "^(NAME|VERSION|PRETTY_NAME)="
  echo "PWD=$(pwd)"
  echo "HOME=$HOME"
  uname -m
'
```

출력 결과:

```text
NAME="Rocky Linux"
VERSION="9.8 (Blue Onyx)"
PRETTY_NAME="Rocky Linux 9.8 (Blue Onyx)"
PWD=/Users/oyr
HOME=/home/oyr.guest
aarch64
```

> **실무 팁 — `PWD`와 `$HOME`이 다른 이유**
> `limactl shell`은 기본적으로 macOS에서 명령을 친 디렉터리(`/Users/oyr`)를 그대로 작업 경로(`PWD`)로 유지합니다. 하지만 위 설정에서 `~`는 `writable: false`(읽기 전용)이므로, 리눅스 내부에서 Git 클론이나 빌드를 하려면 반드시 **네이티브 디스크(`/dev/vda3`) 위인 `$HOME` (`/home/oyr.guest`)**으로 이동해 작업해야 합니다.

이제 깔끔한 Rocky Linux 9.8 (`aarch64`) 서버가 준비되었습니다. 다음 2편에서는 이 환경에 Git을 설치하고 `LeeYudok/skills` 저장소를 내려받아 37개 스킬을 실무 관점에서 검증해 봅니다.

[^rhel]: **RHEL (Red Hat Enterprise Linux)**: 레드햇이 만드는 기업용 상용 리눅스 배포판입니다. 긴 지원 기간(보통 10년)과 보수적이고 안정적인 패키지 정책으로 금융·공공·엔터프라이즈 서버의 사실상 표준 역할을 합니다.
[^shell]: **셸 (Shell)**: 사용자가 입력한 텍스트 명령어를 해석해 운영체제 커널에 전달하는 프로그램입니다. macOS 기본은 `zsh`, Rocky Linux 기본은 `bash`입니다.
[^selinux]: **SELinux (Security-Enhanced Linux)**: 리눅스 커널 수준의 강제 접근 제어(MAC) 보안 모듈입니다. 일반 파일 권한(`rwx`) 외에 프로세스·파일마다 보안 레이블(컨텍스트)을 붙여 허가되지 않은 접근을 원천 차단합니다.
[^systemd]: **systemd**: 최신 리눅스 배포판의 표준 초기화(PID 1) 및 서비스 관리자입니다. 백그라운드 서버(데몬)의 시작·중지·자동 재시작·부팅 시 자동 실행·로그 수집(`journalctl`)을 통합 관리합니다.
[^lima]: **Lima (Linux Machines)**: 주로 macOS에서 리눅스 가상머신을 명령어 한 줄로 띄우고 파일 공유·포트 포워딩을 자동화해 주는 오픈소스 도구입니다.
[^rocky]: **Rocky Linux**: CentOS 정책 변경 이후 RHEL과 100% 바이너리 호환을 목표로 만들어진 무료 커뮤니티 기업용 리눅스입니다. 9.8은 9.x 계열의 안정화 마이너 릴리즈입니다.
[^vm]: **VM (Virtual Machine, 가상머신)**: 물리 컴퓨터(호스트) 안에 하이퍼바이저를 통해 독립된 CPU·메모리·디스크·커널을 갖춘 또 하나의 컴퓨터(게스트)를 소프트웨어로 구현한 환경입니다.
[^vz]: **vmType: vz (Apple Virtualization.framework)**: macOS가 자체 제공하는 고성능 가상화 프레임워크입니다. QEMU 에뮬레이터보다 오버헤드가 훨씬 적고 Apple Silicon에서 네이티브에 가까운 속도를 냅니다.
[^virtiofs]: **virtiofs**: 호스트 OS와 게스트 리눅스 VM 사이에 디렉터리를 빠르고 POSIX 호환성 높게 공유하기 위한 가상 파일시스템 프로토콜입니다. 구형 `9p`보다 I/O 성능이 크게 우수합니다.
[^mount]: **마운트 (Mount)**: 디스크 파티션이나 외부 공유 폴더를 리눅스 디렉터리 트리의 특정 경로(예: `/Users/oyr`)에 연결해 로컬 폴더처럼 접근할 수 있게 하는 작업입니다.
[^port-forwarding]: **포트 포워딩 (Port Forwarding)**: VM 내부의 네트워크 포트(예: `3000`)로 들어오는 연결을 호스트(macOS)의 동일한 로컬 포트(`localhost:3000`)로 자동 중계해 주는 기능입니다.
[^homebrew]: **Homebrew**: macOS(및 Linux)에서 CLI 도구와 앱을 `brew install` 한 줄로 설치·업데이트할 수 있게 해주는 대표적인 패키지 관리자입니다.
[^qcow2]: **qcow2 (QEMU Copy-On-Write v2)**: 가상머신의 디스크 이미지를 저장하는 표준 포맷입니다. 할당한 200GiB를 처음부터 통째로 차지하지 않고 실제 쓴 만큼만 호스트 용량을 사용(thin provisioning)합니다.
[^sha256]: **SHA-256 다이제스트 (Digest)**: 파일 내용을 256비트(64자리 16진수) 고유 지문으로 요약한 해시값입니다. 다운로드한 이미지가 전송 중 손상되거나 악의적으로 변조되지 않았는지 검증할 때 사용합니다.
[^aarch64]: **aarch64 (ARM64)**: 64비트 ARM 명령어 집합 아키텍처의 리눅스 표기명입니다. Apple Silicon 맥과 AWS Graviton 서버가 이 아키텍처를 쓰므로, 바이너리를 내려받을 때 `amd64`/`x86_64`가 아닌 `arm64`/`aarch64`용을 선택해야 합니다.
[^readonly]: **읽기 전용 (Read-Only)**: 파일을 읽을 수는 있지만 수정·삭제·생성은 커널 수준에서 차단하는 마운트 옵션입니다. 실험 중인 VM이 호스트의 중요 파일을 실수로 지우는 사고를 예방합니다.
[^containerd]: **containerd**: Docker나 Kubernetes 아래에서 컨테이너 이미지 풀·실행을 담당하는 업계 표준 컨테이너 런타임 데몬입니다. 순수 리눅스 서버 용도라면 비활성화해 메모리를 아낄 수 있습니다.
[^ssh]: **SSH (Secure Shell)**: 암호화된 네트워크 채널을 통해 원격 리눅스 서버에 안전하게 로그인하고 명령을 실행하거나 파일을 전송하는 표준 프로토콜입니다.
