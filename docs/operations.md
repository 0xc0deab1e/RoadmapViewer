# 로드맵 운영

GitHub Issue가 작업과 목표의 원본입니다. RoadmapViewer는 공개 Issue의 구조화 블록만 읽습니다. BattleLab 제품 트리에 별도 로드맵 파일을 만들지 않습니다.

## 최소 갱신 절차

1. **작업 발견**: 열린·닫힌 Issue에서 같은 안정 ID와 작업 범위를 찾습니다. 이미 있으면 재사용합니다. 신규 세부 작업은 의미 있는 산출물이 생길 때 목표 또는 상위 작업에 연결합니다. 미리 전부 분해할 필요는 없습니다.
2. **착수**: 실제 기술적 선행 작업만 `dependsOn`에 추가합니다. 사용자 입력, 명세 확정, 실게임 관측, 외부 자료는 `externalConditions`에 기록합니다. 확인된 자료를 얻기 전에는 `unknown`을 유지합니다. 사람의 답변 자체나 자료 확보 조건은 별도 작업 Issue로 만들지 않습니다.
3. **위임과 PR**: 착수 시 `in_progress`로 바꾸고 작업의 링크와 범위, 검증 조건을 Dot 또는 Codex에 전달합니다. 검수 시 `in_review`로 바꾸고 관련 PR을 연결합니다. PR이 여러 개 필요하면 `Refs #번호`를 사용합니다. PR 병합이나 라벨만으로 완료 처리하지 않습니다.
4. **완료**: Issue의 완료 조건을 직접 확인하고 구현·검증의 공개 근거를 `completionEvidence` 및 링크에 기록합니다. 달성 근거가 있을 때 `done`으로 바꾸고 완료 사유로 Issue를 닫습니다. 확인된 실제 완료일은 `completedAt`, 날짜를 모르면 `null`입니다. 소급 등록일이나 Issue 종료 시각을 대신 넣지 않습니다. 완료 여부가 확인되지 않으면 `unknown`, 기다리기로 결정했다면 `on_hold`를 사용합니다. 취소는 사유를 남기고 `canceled` 및 GitHub의 계획 없음 사유로 닫습니다.
5. **목표 평가**: 목표의 `achievement`는 자체 달성 조건과 증거에 따라 별도로 검토합니다. 신규 작업이나 분해 때문에 수치를 낮추지 않습니다. 신규 결함이 기존 달성 근거를 무효화했거나 목표 범위를 변경했다면 영향을 받은 조건과 이유를 목표에 기록합니다. 모든 하위 작업이 닫혀도 목표가 자동 달성되지는 않습니다.

## Issue CLI

Node.js 22+와 [최신 GitHub CLI](https://cli.github.com/manual/gh_api)가 필요합니다. GitHub.com에 로그인한 `gh`를 사용하며, 기본은 **dry-run**입니다. 로그인된 계정의 읽기·쓰기 권한은 별개입니다. 별도 토큰이나 서버를 생성할 필요는 없습니다. `--repo`에는 작업할 **공개** 저장소를 명시합니다.

```sh
node scripts/issue.mjs --repo OWNER/REPO find D9
node scripts/issue.mjs --repo OWNER/REPO check

node scripts/issue.mjs --repo OWNER/REPO upsert task.json
node scripts/issue.mjs --repo OWNER/REPO upsert task.json --apply

node scripts/issue.mjs --repo OWNER/REPO patch D9 status.json
node scripts/issue.mjs --repo OWNER/REPO patch D9 status.json --apply

node scripts/issue.mjs --repo OWNER/REPO gate D9 observation.json --apply
node scripts/issue.mjs --repo OWNER/REPO link D9 pr.json --apply
```

- `upsert`: [작업 계약](contract.md)의 전체 레코드(작업 또는 목표)를 사용합니다. 기존 ID의 동일 레코드는 재사용하고, 이미 있는 다른 레코드를 덮어쓰지 않습니다. 직접 확인한 기존 미태그 Issue는 `--issue NUMBER`로 채택합니다. 기존 본문·Issue 제목·댓글·라벨은 바꾸지 않습니다.
- `patch`: 예를 들어 `{"status":"in_progress"}`처럼 바뀐 필드만 전달합니다. 목록 필드는 지정하면 목록 전체를 교체합니다. stable ID는 수정할 수 없습니다. 완료 예: `{"status":"done","completionEvidence":"PR과 고정 Fixture 회귀로 조건을 확인했다.","completedAt":null}`.
- `gate`: 외부 조건 한 건을 ID 기준으로 추가하거나 갱신합니다. 첫 등록에는 `{"id":"live-input","kind":"observation","description":"동일 조건 캡처 확보","state":"unmet"}`처럼 조건을 정의합니다. 갱신에는 `{"id":"live-input","state":"met","evidence":"공개 검증 자료"}`처럼 달라진 값만 전달해도 됩니다.
- `link`: `{"label":"PR #7","url":"https://github.com/OWNER/REPO/pull/7"}`를 전달합니다. 이미 연결한 URL이면 그 항목만 교체합니다.
- `check`: 열린·닫힌 Issue를 모두 가져와 중복, 관계, 완료 상태 등의 진단을 표시합니다. 진단이 있으면 0이 아닌 종료 코드로 끝납니다. 쓰기 명령은 입력을 검증하고 새로운 정합성 오류를 유발하는 변경을 거부합니다.

기존 narrative는 블록 밖에 남습니다. 명령은 쓰기 직전에 원래 Issue의 내용을 다시 확인하고, 신규 등록이라면 전체 목록의 중복을 다시 확인합니다. GitHub에는 고유 작업 ID의 원자적 등록 제약이 없으므로 동시에 여러 작성자가 같은 ID를 만들지 않습니다. 연결이 끊기거나 새 Issue가 열린 채로 남았다면 `find`와 `check`를 실행한 뒤 **같은 명령을 dry-run**으로 재확인하세요. 등록된 ID라면 새 Issue를 만들지 않고 필요한 상태만 복구합니다. 이미 닫힌 Issue의 사유만 잘못된 경우 `--repair-close-reason --apply`는 의도적으로 다시 열고 올바른 사유로 닫습니다. GitHub 활동 기록이 남습니다.

## 수집, 게시, 탐색

- 프로젝트별 공개 저장소를 RoadmapViewer 설정에서 명시합니다. 비공개 데이터, 인증 정보, 원본 세션 로그, 개인 계정 식별정보를 공개 Issue나 스냅샷에 넣지 않습니다.
- GitHub Actions가 약 1시간 간격, 메인 브랜치 push 또는 수동 실행 시 새 스냅샷을 생성합니다. 예약 실행은 지연될 수 있습니다. 브라우저 재조회는 이미 게시된 스냅샷을 받아 오는 동작이며 GitHub 데이터를 새로 수집하지 않습니다.
- Viewer를 오래 열어 두면 브라우저 재활성화 또는 타이머에 따라 재조회하며, 수동 갱신도 가능합니다. 공개 상태가 확인된 프로젝트는 수집 실패 시 마지막 정상 사본을 유지하고 갱신 시각과 오류를 따로 보여줍니다. 공개 여부가 확인되지 않은 프로젝트는 다시 게시하지 않습니다. 수집 오류는 작업 취소가 아닙니다. 일시적 전체 수집 실패는 배포를 실패시켜 기존 사이트를 유지합니다. 명시적인 비공개 전환은 해당 스냅샷을 게시하지 않습니다.
- 로드맵 갱신이 급하면 먼저 GitHub Issue를 수정한 뒤 RoadmapViewer의 Actions에서 게시 워크플로를 수동으로 실행합니다. 기존 배포가 없다면 **Settings → Pages → Source → GitHub Actions**를 확인합니다. 보호 규칙을 변경하지 않습니다.

## 장기 범위와 이력 연결

먼저 원본 명세가 의도한 결과 단위로 목표를 나눈다. 우선 구현하고 싶은 기술을 전부 Issue로 분리하지 말고, 선택 후보나 유보 사항은 목표의 `scopeItems`에 기록한다. 실제 작업은 결정·전제·검증 기준이 생긴 시점에 등록한다. 기존 작업이 여러 목표에 기여하면 ID를 유지하고 `relatedGoals`를 사용한다. 목표 범위를 변경할 때 수용 조건과 근거, 대체/유보 판단 이유를 같이 갱신한다.
