<div align="center">

# oyr.io

**외부 CDN 없이 순수 HTML · CSS · 바닐라 JS로 만든 Velog 스타일 Hugo 기술 블로그 & 인프라 스터디북**

[![Hugo](https://img.shields.io/badge/SSG-Hugo%20Extended-FF4088?logo=hugo&logoColor=white)](https://gohugo.io/)
[![Locale](https://img.shields.io/badge/Locale-ko--kr%20(CJK)-12B886?logo=markdown&logoColor=white)](#key-features)
[![Zero CDN](https://img.shields.io/badge/Runtime-Zero%20External%20CDN-2ea44f?logo=google-chrome&logoColor=white)](#key-features)
[![Posts](https://img.shields.io/badge/Posts-7%20Guides-0969da?logo=bookstack&logoColor=white)](#published-posts)
[![Theme](https://img.shields.io/badge/Theme-Velog%20Light%20%2F%20Dark-20c997?logo=css3&logoColor=white)](#key-features)

<br/>

<p>
  <a href="#quick-start">
    <img src="https://img.shields.io/badge/Quick%20Start-Local%20Build-1f6feb?style=for-the-badge&logo=rocket&logoColor=white" alt="Quick Start"/>
  </a>
  <a href="#architecture">
    <img src="https://img.shields.io/badge/Architecture-Hugo%20Flow-8957e5?style=for-the-badge&logo=diagramsdotnet&logoColor=white" alt="Architecture"/>
  </a>
  <a href="#project-structure">
    <img src="https://img.shields.io/badge/Project-Structure-238636?style=for-the-badge&logo=files&logoColor=white" alt="Project Structure"/>
  </a>
</p>

[Demo](#demo) · [Tech Stack](#tech-stack) · [Architecture](#architecture) · [Key Features](#key-features) · [Installation](#download--installation) · [Quick Start](#quick-start) · [Posts](#published-posts) · [Structure](#project-structure) · [References](#references--inspirations)

</div>

---

## Demo

<div align="center">
  <img src="./docs/demo.gif" alt="oyr.io Velog-style Hugo blog demo" width="100%"/>
</div>

`oyr.io`는 **Rocky Linux 9.8(Lima VM) · Gitea/Forgejo · MCP · 멀티 에이전트 오케스트레이션 · Bubble Tea TUI** 구축 과정을 스터디북 형태로 정리한 Hugo 기반 기술 블로그입니다. 외부 테마 서브모듈이나 외부 폰트·CDN에 의존하지 않고 저장소 안의 템플릿, CSS, 바닐라 JS만으로 동작해 오프라인·폐쇄망 환경에서도 빠르고 일관된 읽기 경험을 제공합니다.

---

## Tech Stack

<div align="center">

![Hugo](https://img.shields.io/badge/Hugo-FF4088?style=for-the-badge&logo=hugo&logoColor=white)
![Markdown](https://img.shields.io/badge/Markdown%20(Goldmark)-000000?style=for-the-badge&logo=markdown&logoColor=white)
![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=for-the-badge&logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3%20Variables-1572B6?style=for-the-badge&logo=css3&logoColor=white)
![JavaScript](https://img.shields.io/badge/Vanilla%20JS-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)
![TOML](https://img.shields.io/badge/TOML-9C4121?style=for-the-badge&logo=toml&logoColor=white)
![Bash](https://img.shields.io/badge/Bash-4EAA25?style=for-the-badge&logo=gnubash&logoColor=white)
![Gitea](https://img.shields.io/badge/Gitea%20%2F%20Forgejo-609926?style=for-the-badge&logo=gitea&logoColor=white)

</div>

---

## Architecture

<div align="center">
  <img src="./docs/architecture.svg" alt="oyr.io Architecture Map" width="100%"/>
</div>

> **외부 의존성 없는 정적 빌드**: 외부 CSS/JS CDN이나 별도 테마 서브모듈 없이 `hugo.toml`과 `layouts/`·`static/`만으로 완결된 정적 사이트(`public/`)를 생성합니다.

---

## Key Features

| 영역 | 주요 기능 | 소스 위치 |
| :--- | :--- | :--- |
| **라이트 / 다크 테마** | Velog 스타일 민트 포인트(`#12B886` / `#20C997`) 테마와 시스템 설정·로컬 저장 기반 자동 전환을 지원합니다. | [`static/css/velog.css`](./static/css/velog.css), [`baseof.html`](./layouts/_default/baseof.html) |
| **3단 아티클 레이아웃** | 좌측 빠른 도구(각주 이동·URL 복사·맨 위로), 중앙 본문, 우측 고정 목차로 긴 기술 문서도 편하게 읽을 수 있습니다. | [`single.html`](./layouts/_default/single.html) |
| **실시간 목차 추적(Scrollspy)** | 스크롤 위치에 따라 현재 읽고 있는 소제목을 우측 목차에서 실시간으로 강조합니다. | [`static/js/velog.js`](./static/js/velog.js) |
| **인터랙티브 용어 각주 팝오버** | 본문의 위첨자 각주 번호에 마우스를 올리거나 클릭하면 문서 하단으로 이동하지 않고도 개념 설명 팝오버를 바로 확인합니다. | [`static/js/velog.js`](./static/js/velog.js), [`hugo.toml`](./hugo.toml) |
| **즉시 검색 & 태그 필터** | 홈 피드에서 키워드 검색과 태그 필터를 클라이언트에서 지연 없이 처리하며 `/series/`, `/tags/` 모아보기를 제공합니다. | [`index.html`](./layouts/index.html), [`terms.html`](./layouts/_default/terms.html) |
| **시리즈 탐색 & 코드 복사** | 연재 시리즈 목차 접기, 이전/다음 편 이동, 코드 블록 원클릭 복사 버튼을 기본 내장했습니다. | [`single.html`](./layouts/_default/single.html), [`static/js/velog.js`](./static/js/velog.js) |
| **한국어(CJK) 최적화** | 한국어 기준 읽기 시간 계산(`hasCJKLanguage = true`)과 `github-dark` 코드 구문 강조를 적용했습니다. | [`hugo.toml`](./hugo.toml) |

---

## Download & Installation

정적 사이트 소스 저장소이므로 **Hugo Extended**만 설치되어 있으면 바로 빌드하고 실행할 수 있습니다.

```bash
# 1. 저장소 클론
git clone https://github.com/wooring12/oyr.io.git
cd oyr.io

# 2. Hugo 버전 확인 (hugo.toml은 v0.170+ locale 키 기준)
hugo version
```

> **Hugo 설치 안내**: macOS에서는 `brew install hugo`로 설치할 수 있으며, Rocky Linux 9.8(`aarch64`)에서는 [gohugoio/hugo Releases](https://github.com/gohugoio/hugo/releases)의 `hugo_extended_*_linux-arm64.tar.gz`를 체크섬 검증 후 `/usr/local/bin/hugo`에 배치해 사용합니다.

---

## Quick Start

### 1. 로컬 개발 서버 실행 (실시간 리로드)

```bash
hugo server --bind 127.0.0.1 --port 1313
# 브라우저에서 http://localhost:1313/ 접속
```

### 2. 정적 사이트 프로덕션 빌드

```bash
./scripts/build.sh
# 내부 실행: hugo --minify --gc
# 출력 경로: ./public/
```

### 3. 새 포스트 작성 형식

`content/posts/` 아래에 아래와 같은 프론트매터로 마크다운 파일을 추가합니다.

```markdown
---
title: "포스트 제목"
date: 2026-12-03T12:00:00+09:00
weight: 8
chapter: "8편"
description: "홈 피드 카드에 표시될 요약 설명"
tags: ["Hugo", "Linux"]
series: ["Lima + Rocky Linux 9.8 로컬 개발환경 & 셀프호스팅 구축기"]
---

본문 내용과 기술 용어 각주[^term]를 작성합니다.

[^term]: **용어**: 마우스를 올리거나 클릭하면 팝오버로 표시됩니다.
```

---

## Published Posts

현재 `content/posts/`에 수록된 7편의 기술 튜토리얼 및 스터디북입니다.

| # | 파일명 | 주요 주제 | 태그 |
| :---: | :--- | :--- | :--- |
| 1 | `01-lima-rocky9-vm.md` | macOS + Lima(`vz`) Rocky Linux 9.8 `aarch64` VM 구성 | `Lima`, `RockyLinux`, `macOS`, `VM`, `aarch64` |
| 2 | `02-skills-clone-and-audit.md` | 스킬 레포 클론 및 37개 스킬 단독 개발 충분성 3층위 감사 | `Git`, `Skills`, `RockyLinux`, `Python`, `SQLite`, `Audit` |
| 3 | `03-gitea-forgejo-mcp-setup.md` | Gitea·Forgejo + 공식 MCP 서버 4종 설치 및 `systemd` 포트 분리 | `Gitea`, `Forgejo`, `MCP`, `systemd`, `SELinux`, `RockyLinux` |
| 4 | `04-gitea-io-hugo-velog-blog.md` | Gitea `.io` 저장소 연동, Hugo Velog 커스텀 테마 및 `post-receive` 자동 빌드 | `Hugo`, `Gitea`, `Velog`, `SSG`, `Markdown`, `Blog` |
| 5 | `05-dev-units-opensource-license-guide.md` | 소프트웨어 단위, 오픈소스 저장소 판독법, npm 원리, 라이선스 신호등 | `Architecture`, `OpenSource`, `License`, `npm`, `Linux`, `Glossary` |
| 6 | `06-orca-dok3-multi-agent-orchestration.md` | Orca ADE + `dok3orchestrator` MCP 멀티 에이전트 오케스트레이션 및 원격 이중 동기화 | `Orchestration`, `Orca`, `MCP`, `dok3orchestrator`, `GitLab`, `GPG` |
| 7 | `07-bubbletea-cjk-ecosystem-tui.md` | Go + Bubble Tea CJK 폭 정렬 관제 TUI & 내장 경량 LLM 요약 에이전트 | `Go`, `BubbleTea`, `Lipgloss`, `TUI`, `CJK`, `LLM`, `dok3orchestrator` |

---

## Project Structure

```text
oyr.io/
├── .gitignore                        # /public/, /resources/_gen/, .hugo_build.lock 제외
├── hugo.toml                         # ko-kr 로캘, CJK 설정, Goldmark/Highlight, Gitea/Forgejo 링크
├── content/
│   └── posts/                        # 01~07 마크다운 기술 튜토리얼 & 스터디북 (7편)
├── docs/
│   ├── architecture.svg              # 아키텍처 다이어그램
│   └── demo.gif                      # 실제 블로그 화면·필터·다크모드·각주 팝오버 데모 GIF
├── layouts/
│   ├── index.html                    # Velog 프로필 · 탭 · 실시간 검색/태그 필터 피드
│   └── _default/
│       ├── baseof.html               # 공통 헤더 · 다크모드 초기화 · 푸터
│       ├── list.html                 # 태그/시리즈별 글 목록
│       ├── single.html               # 좌측 도구 레일 · 시리즈 박스 · 본문 · 이전/다음 글 · 우측 목차
│       └── terms.html                # 전체 시리즈 그리드 & 태그 클라우드
├── scripts/
│   └── build.sh                      # hugo --minify --gc 정적 사이트 빌드 스크립트
└── static/
    ├── css/
    │   └── velog.css                 # 라이트/다크 CSS 변수 · 반응형 3단 레이아웃 스타일
    └── js/
        └── velog.js                  # 테마 전환 · 검색 · Scrollspy · 코드 복사 · 각주 팝오버
```

---

## References & Inspirations

| 분류 | 레퍼런스 | 본 저장소 반영 사항 |
| :--- | :--- | :--- |
| **Static Site Engine** | [Hugo Documentation](https://gohugo.io/documentation/) | Go HTML 템플릿, `hasCJKLanguage = true`, `tags`/`series` 분류, `--minify --gc` 빌드 |
| **Markdown Parser** | [Goldmark (yuin/goldmark)](https://github.com/yuin/goldmark) | `footnote`, `table`, `strikethrough`, `taskList` GFM 확장 및 각주 렌더링 |
| **Syntax Highlighting** | [Chroma](https://github.com/alecthomas/chroma) | `hugo.toml` `[markup.highlight]` (`style = "github-dark"`, `codeFences = true`) |
| **Config Format** | [TOML Specification](https://toml.io/en/) | `hugo.toml` 기반 사이트 파라미터 및 마크다운 렌더러 설정 |
| **Browser APIs** | [MDN IntersectionObserver](https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API) · [Clipboard API](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard_API) | 우측 목차 Scrollspy 강조 및 코드 블록·URL 원클릭 복사 |
| **Self-Hosted Git Forge** | [Gitea](https://about.gitea.com/) · [Forgejo](https://forgejo.org/) | 로컬 저장소 연결(`:3000`, `:3001`) 및 `post-receive` 훅 기반 자동 배포 구조 |

---

## License

이 저장소에는 별도의 `LICENSE` 파일이 포함되어 있지 않습니다. 개인 기술 블로그 및 학습 기록 목적으로 운영됩니다.
