---
title: "[4편] Gitea에 .io 블로그 저장소 연결하고 Hugo로 Velog 스타일 기술 블로그 구축하기"
date: 2026-11-30T15:15:00+09:00
weight: 4
chapter: "4 / 5편"
description: "Gitea API로 oyr/oyr.io 저장소를 만들고, Hugo Extended로 Velog 감성의 테마·시리즈·목차·인터랙티브 개념 각주를 구현한 뒤 git push 자동 빌드까지 완성합니다."
tags: ["Hugo", "Gitea", "Velog", "SSG", "Markdown", "Blog"]
series: ["Lima + Rocky Linux 9.8 로컬 개발환경 & 셀프호스팅 구축기"]
---

지금 보고 계신 바로 이 블로그가 1~3편의 결과물 위에서 실제로 동작하고 있습니다. 마지막 4편에서는 **Gitea에 `.io`[^io-blog] 블로그 저장소를 만들고, Hugo[^hugo]로 Velog 감성의 정적 블로그를 설계한 뒤, `git push`만으로 자동 갱신되도록 묶는 전체 구조**를 정리합니다.

---

## 1. Gitea에 `oyr/oyr.io` 저장소 생성하기

3편에서 만든 Gitea 관리자(`oyr`)의 Personal Access Token은 로컬 전용 파일(`~/.config/gitea-local-creds.env`, 권한 `0600`)에 안전하게 분리 보관합니다. 그리고 Gitea REST API로 `oyr.io` 저장소를 생성합니다.

```bash
source ~/.config/gitea-local-creds.env

curl -fsS -X POST "${GITEA_URL}/api/v1/user/repos" \
  -H "Authorization: token ${GITEA_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "oyr.io",
    "description": "Rocky Linux 9.8 + Lima + Gitea/Forgejo + MCP + Hugo 기술 블로그",
    "private": false,
    "default_branch": "main"
  }'
```

생성이 끝나면 `http://localhost:3000/oyr/oyr.io`에서 웹 UI로 글 소스, 커밋 이력, 마크다운 변경 사항을 모두 관리할 수 있습니다.

---

## 2. Hugo Extended 공식 바이너리 설치

Hugo는 Go로 만든 초고속 정적 사이트 생성기(SSG)[^ssg]입니다. SCSS/이미지 처리 등 확장 기능을 포함한 **Hugo Extended[^hugo-extended]** (`v0.170.1`, `linux/arm64`)를 체크섬 검증 후 설치합니다.

```bash
curl -fsSL -o hugo_extended_0.170.1_linux-arm64.tar.gz \
  https://github.com/gohugoio/hugo/releases/download/v0.170.1/hugo_extended_0.170.1_linux-arm64.tar.gz
curl -fsSL -o hugo_0.170.1_checksums.txt \
  https://github.com/gohugoio/hugo/releases/download/v0.170.1/hugo_0.170.1_checksums.txt
grep "hugo_extended_0.170.1_linux-arm64.tar.gz$" hugo_0.170.1_checksums.txt | sha256sum -c -

tar -xzf hugo_extended_0.170.1_linux-arm64.tar.gz
sudo install -m 0755 -o root -g root hugo /usr/local/bin/hugo
sudo restorecon -v /usr/local/bin/hugo
hugo version
```

---

## 3. Velog 스타일 커스텀 테마 설계 포인트

외부 서브모듈 테마에 의존하면 폐쇄망에서 깨지거나 Velog 특유의 읽기 경험이 흐려집니다. 그래서 외부 CDN 없이 **순수 HTML + CSS 변수[^css-vars] + 바닐라 JS**만으로 Velog의 핵심 디테일을 직접 구현했습니다.

### 디렉터리 구조

```text
~/workspace/oyr.io/
├── hugo.toml                 # 사이트 설정 (TOML)
├── content/posts/            # 마크다운 튜토리얼 1~4편
├── layouts/
│   ├── _default/baseof.html  # 공통 헤더·다크모드·푸터
│   ├── _default/single.html  # 3단 레이아웃(좌측 레일 + 768px 본문 + 우측 TOC)
│   ├── _default/list.html    # 태그·시리즈별 목록
│   ├── _default/terms.html   # 전체 태그·시리즈 허브
│   └── index.html            # Velog @프로필 + 탭 + 실시간 검색 피드
├── static/css/velog.css      # Velog 라이트/다크 테마 (#12B886 민트)
├── static/js/velog.js        # 검색·Scrollspy·코드 복사·각주 팝오버
└── scripts/build.sh          # 정적 빌드 스크립트
```

### 구현한 Velog 시그니처 UX 5가지

1. **컬러와 다크 모드**: Velog 고유의 민트(`#12B886`) 액센트, 라이트(`#FFFFFF`/`#F8F9FA`) ↔ 다크(`#121212`/`#1E1E1E`) 즉시 전환(`localStorage` 저장).
2. **시리즈 박스 & 분류체계(Taxonomy)[^taxonomy]**: 프론트매터[^frontmatter]의 `series` 필드로 같은 시리즈 글들을 자동 묶어 상단 민트 리본 박스와 접기/펼치기, 이전·다음 편 이동을 제공합니다.
3. **오른쪽 플로팅 목차 & Scrollspy[^scrollspy]**: 넓은 화면에서 768px 본문 옆에 고정 목차를 두고, `IntersectionObserver`[^intersection-observer]로 현재 읽는 소제목을 민트색으로 실시간 하이라이트합니다.
4. **개념 각주(Footnote)[^footnote] 팝오버**: Hugo의 Goldmark[^goldmark] 마크다운[^markdown] 파서가 생성한 `[^용어]` 각주를 민트 위첨자 배지로 스타일링하고, 마우스를 올리거나 클릭하면 본문을 떠나지 않고 즉시 개념 설명 팝오버가 뜨도록 만들었습니다.
5. **실시간 검색 & 코드 복사**: 홈 피드에서 제목·요약·태그를 즉시 필터링하고, 모든 코드 블록 우측 상단에 원클릭 복사 버튼을 자동 부착합니다.

### `hugo.toml`[^toml] 핵심 설정

```toml
baseURL = "http://localhost:1313/"
languageCode = "ko-kr"
title = "oyr.io"
hasCJKLanguage = true

[taxonomies]
  tag = "tags"
  series = "series"

[markup.goldmark.extensions]
  footnote = true
  table = true
  typographer = false
```

`hasCJKLanguage = true`를 켜두어야 한국어 글자 수와 읽기 예상 시간(`약 N분 읽기`)이 정확하게 계산됩니다.

---

## 4. Gitea 원격 저장소 푸시 및 `git push` 자동 배포 연동

이제 로컬 블로그 디렉터리를 Git 저장소로 초기화해 Gitea 원격 저장소[^remote]로 푸시합니다. 그리고 `rocky9`의 **`hugo-blog.service` (`systemd`)**가 `/var/www/oyr.io`의 빌드 산출물을 포트 `1313`으로 상시 서빙하고, Gitea 베어 저장소[^bare-repo]의 **`post-receive` 훅[^post-receive]**이 푸시를 감지할 때마다 자동으로 `hugo --minify --gc`[^minify-gc]를 재실행하도록 연결합니다.

```text
[로컬/에이전트 글 수정]
        │  git push origin main
        ▼
[Gitea :3000 (oyr/oyr.io)]
        │  post-receive 훅 자동 실행
        ▼
[hugo --minify --gc  →  /var/www/oyr.io]
        │
        ▼
[hugo-blog.service (:1313)  →  macOS http://localhost:1313 즉시 반영!]
```

---

## 5. 시리즈를 마치며 — 완성된 로컬 인프라 지도

1편부터 4편까지 한 대의 macOS 위 `rocky9` Lima VM 안에 아래 개발 플랫폼을 모두 자립적으로 구축했습니다.

| 서비스 / 도구 | 접속 주소 / 경로 | 역할 |
|---|---|---|
| **Rocky Linux 9.8 VM** | `limactl shell rocky9` | 12 CPU · 32GiB RAM · 200GiB `aarch64` 리눅스 개발 서버 |
| **Skills 저장소 & 감사 보고서** | `~/workspace/skills/SKILL_AUDIT_REPORT.md` | 37개 스킬 단독 충분성 감사 및 고도화 백로그 |
| **Gitea + `gitea-mcp`** | `http://localhost:3000` (SSH `2222`) | `.io` 블로그 원본 저장소(`oyr/oyr.io`) 및 AI MCP 연동 |
| **Forgejo + `forgejo-mcp`** | `http://localhost:3001` (SSH `2223`) | 커뮤니티 오픈소스 Git 포지 및 AI MCP 연동 |
| **Velog 스타일 Hugo 블로그** | `http://localhost:1313` | `git push`로 자동 갱신되는 기술 문서·튜토리얼 블로그 |

이제 `~/workspace/oyr.io/content/posts/`에 새 마크다운 파일을 쓰고 `git push`만 하면 Gitea 이력 관리와 블로그 게시가 한 번에 끝납니다.

[^io-blog]: **.io 블로그 (Pages 패턴)**: 개발자들이 GitHub Pages(`username.github.io`)처럼 Git 저장소에 마크다운 글을 푸시하면 정적 웹사이트로 자동 발행되는 개인 기술 블로그 운영 관례를 가리킵니다.
[^hugo]: **Hugo**: Go 언어로 작성된 오픈소스 정적 사이트 생성기입니다. 수백 개의 마크다운 글을 수십 밀리초 만에 HTML로 변환할 만큼 빠르고, 단일 바이너리로 설치가 간단합니다.
[^ssg]: **SSG (Static Site Generator, 정적 사이트 생성기)**: 마크다운 문서와 HTML 템플릿을 빌드 시점에 미리 순수 HTML·CSS·JS 파일로 생성해 주는 도구입니다. 런타임 DB가 필요 없어 빠르고 보안 사고 면적이 극히 작습니다.
[^hugo-extended]: **Hugo Extended**: 기본 Hugo에 Sass/SCSS 컴파일과 WebP 이미지 인코딩 등 확장 기능을 포함한 에디션입니다. 테마 호환성을 위해 보통 Extended 버전을 표준으로 설치합니다.
[^css-vars]: **CSS 변수 (CSS Custom Properties)**: `--accent: #12b886`처럼 스타일시트 전역에 재사용 가능한 변수를 정의하는 표준 CSS 기능입니다. `[data-theme="dark"]`에서 변수값만 바꿔 주면 전체 사이트 다크 모드가 깔끔하게 전환됩니다.
[^taxonomy]: **Taxonomy (분류체계)**: Hugo에서 글들을 `tags`, `series`, `categories` 같은 축으로 자동 그룹화해 목록 페이지(`/tags/`, `/series/`)를 만들어 주는 기능입니다.
[^frontmatter]: **Front Matter (프론트매터)**: 마크다운 파일 맨 위 `---`(YAML) 또는 `+++`(TOML) 사이에 적는 메타데이터 블록입니다. 제목, 작성일, 태그, 시리즈, 정렬 가중치(`weight`) 등을 선언합니다.
[^scrollspy]: **Scrollspy**: 사용자가 문서를 아래로 스크롤할 때 현재 화면에 보이는 섹션 제목을 감지해 목차(TOC)의 해당 항목을 자동으로 강조 표시해 주는 UI 패턴입니다.
[^intersection-observer]: **IntersectionObserver**: 웹 브라우저가 기본 제공하는 고성능 API로, 특정 HTML 요소(예: `<h2>` 제목)가 화면 뷰포트에 들어오거나 나가는 시점을 스크롤 이벤트 부하 없이 비동기로 감지합니다.
[^footnote]: **각주 (Footnote)**: 본문 흐름을 끊지 않으면서 용어 설명이나 출처를 번호 위첨자(`[^키]`)로 연결해 하단이나 팝오버에 덧붙이는 문서 작성 기법입니다.
[^goldmark]: **Goldmark**: Hugo가 기본 내장한 Go 기반 CommonMark/GFM 호환 마크다운 렌더러입니다. 확장 옵션으로 표, 취소선, 체크박스, 각주를 네이티브 지원합니다.
[^markdown]: **Markdown (마크다운)**: `# 제목`, `**강조**`, `` `코드` `` 같은 단순한 평문 기호로 구조화된 문서를 작성할 수 있는 경량 마크업 언어입니다. Git diff로 변경점을 추적하기에 최적화되어 있습니다.
[^toml]: **TOML (Tom's Obvious, Minimal Language)**: 사람이 읽기 쉽고 들여쓰기 실수가 적은 설정 파일 포맷입니다. Hugo(`hugo.toml`), Rust(`Cargo.toml`), Python(`pyproject.toml`) 등에서 표준으로 쓰입니다.
[^remote]: **원격 저장소 (Remote)**: 내 로컬 Git 저장소와 동기화(`push`/`pull`)하는 서버 측 저장소 주소입니다. 관례적으로 기본 원격 이름을 `origin`이라고 부릅니다.
[^bare-repo]: **베어 저장소 (Bare Repository)**: 워킹 트리(체크아웃된 일반 파일) 없이 오직 `.git` 내부 데이터베이스와 훅(`hooks/`)만 보관하는 서버 전용 Git 저장소 구조입니다. Gitea가 `/var/lib/gitea/data/gitea-repositories/` 아래에 이 형태로 저장소를 관리합니다.
[^post-receive]: **post-receive 훅 (Hook)**: 클라이언트가 원격 Git 저장소에 `git push`를 완료한 직후 서버에서 자동 실행되는 셸 스크립트입니다. 별도 무거운 CI 서버 없이도 즉시 정적 블로그를 재빌드할 수 있습니다.
[^minify-gc]: **Minify / GC (`hugo --minify --gc`)**: `--minify`는 생성된 HTML·CSS·JS의 공백을 압축해 전송 크기를 줄이고, `--gc`(Garbage Collection)는 사용하지 않는 빌드 캐시 파일을 정리하는 옵션입니다.
