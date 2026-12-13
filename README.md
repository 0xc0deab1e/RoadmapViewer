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
