# RoadmapViewer

공개 GitHub Issues의 프로젝트 목표, 착수 조건과 작업 선후 관계를 보여 주는 읽기 전용 로드맵입니다. 구조화된 공개 Issue만 스냅샷으로 배포합니다. GitHub Projects, 별도 서버, 데이터베이스 또는 CodexMetrics가 필요하지 않습니다.

첫 적용 대상은 [BattleLab의 공개 Issues](https://github.com/0xc0deab1e/BattleLab/issues)입니다. BattleLab 제품 트리에 이 사이트의 배포 설정이나 데이터 파일을 넣지 않습니다.

- 그래프 화살표는 **선행 작업 → 후속 작업**입니다. 상위 목표는 작업을 묶는 별도 관계입니다.
- 작업 상태와 착수 가능 여부는 다릅니다. 작업 상세의 근거, 완료 조건, Issue·PR 링크에서 확인할 수 있습니다.
- 갱신 시각은 마지막 성공 스냅샷 기준입니다. 등록 작업 집계는 프로젝트 전체 완성도가 아닙니다.

## 로컬 실행

Node.js 22 이상에서 실행합니다.

```sh
node --test
node scripts/snapshot.mjs
python3 -m http.server 8000 --directory site
```

브라우저에서 `http://localhost:8000/`를 엽니다. 기본 실행은 `site/projects.json`과 프로젝트별 스냅샷을 만들며, 기본 프로젝트만 단독 저장하려면 `node scripts/snapshot.mjs [output-file]`로 바꿀 수 있습니다. 공개 API는 익명으로 읽거나, 수집 프로세스에만 선택적 읽기 토큰 `GITHUB_TOKEN`을 전달합니다. 토큰을 Git이나 브라우저에 제공하지 마세요.

## 배포 및 관리

`roadmap.config.json`에서 `projects`와 `defaultProject`로 공개 저장소를 설정합니다. 기본 BattleLab 외 프로젝트는 사이트에서 전환하거나 `?project=아이디`로 엽니다. 관리자 권한으로 **Settings → Pages → Build and deployment → Source → GitHub Actions**를 선택한 뒤 Actions에서 **Roadmap snapshot and Pages**를 실행합니다. [GitHub Pages 게시 소스 안내](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

- [Issue 및 스냅샷 규격](docs/contract.md)
- [작업 등록·갱신 및 배포 절차](docs/operations.md)
- [BattleLab 초기 이력 복원과 검수 범위](docs/battlelab-restoration.md)
- [BattleLab 목표·작업 교정 감사](docs/battlelab-audit-2026-12-14.md)
- [BattleLab 전체 명세와 로드맵 대응표](docs/battlelab-spec-roadmap.md)

## 목표 지도 사용법

프로젝트 목표는 기본적으로 최상위 목적과 주요 목표만 표시합니다. 상단의 상세 수준으로 모든 하위 목표, 세부 연구·요구 범위, 개별 작업을 차례로 표시하거나, 카드의 **하위** 버튼으로 한 분기만 펼칩니다. **분기 보기**는 다른 최상위 목적과 현재 위치를 남기고 선택한 분기에 집중합니다. **전체 보기**는 초기 조망으로 돌아가며, **맞춤**은 현재 표시된 노드를 기준으로 축척을 조정합니다. 허용한 최소 축척에선 스크롤로 나머지를 볼 수 있습니다.

- 카드 배경색과 상태 라벨은 기록된 목표 달성 상태 또는 작업 진행 상태입니다. 자식 작업 수로 부모 상태를 계산하지 않습니다.
- 목표 지도에서 선은 포함 관계만 뜻합니다. 실제 선후 관계는 별도 **의존 관계** 화면에 있습니다. 작업은 기본 상위 목표에서 한 번만 그리며, 다른 기여 목표는 상세에서 확인합니다.
- 연구·조건부·유보·대체 범위는 실제 Issue를 새로 만들지 않고 세부 범위 카드로 표시합니다. 검색은 해당 항목과 상위 경로를 찾아 줍니다. 완료 작업을 숨겨도 목표는 남습니다.
- 지도의 작업이나 연구 범위 카드를 선택하면 기존 상세 영역에서 근거 또는 외부 착수 조건을 확인할 수 있습니다. 기존 **텍스트 트리**도 사용할 수 있습니다.

실제 BattleLab 스냅샷으로 Chromium에서 검증하려면, Playwright와 Chromium을 준비한 다음 다음과 같이 실행합니다. 두 화면을 PNG로 남기려면 `ROADMAP_SCREENSHOTS`에 저장할 폴더를 지정합니다.

```sh
node --test
ROADMAP_SNAPSHOT=site/data/battlelab.json node tests/ui-roadmap-map.mjs
```

목표 지도에서 **분기 보기**를 선택하면 상위 경로와 형제 목표를 유지한 채 세부
범위만 펼칩니다. 목표 카드나 연구 범위를 선택하면 지도 배치를 바꾸지 않고 상세가
열립니다. **목표 컨텍스트 복사**로 범위, 현재 기반, 연구 질문, 관련 작업·근거 링크를
Markdown으로 복사해 별도의 도구에서 검토할 수 있습니다. 브라우저가 클립보드
쓰기를 허용하지 않으면 같은 내용을 선택 가능한 텍스트로 보여줍니다.
