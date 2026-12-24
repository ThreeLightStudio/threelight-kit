# ThreeLight Kit

**정해 둔 규칙, 읽기 전용 점검, 검증된 버전 기록을 모아 둔 저장소입니다. 에이전트나 사람이 저장소마다 같은 것을 다시 정하지 않게 하는 것이 목적입니다.**

[English](README.md) · [검증 기록](docs/records/README.md) · [변경 이력](CHANGELOG.md) · [기여](CONTRIBUTING.md)

이 문서는 [영어 README](README.md)의 요약입니다. 나머지 문서는 영어로만 제공합니다.

kit에 담긴 것은 두 가지입니다.

- **기록**: 그대로 쓰는 것입니다. [고정 규칙](docs/defaults.md)과 [통과한 버전 조합](docs/records/README.md)입니다.
- **절차**: 기록이 없을 때 어떻게 알아낼지입니다. [하던 일](docs/procedures/work-in-progress.md), [규칙](docs/procedures/rules.md), [정리](docs/procedures/cleanup.md), [문서와 코드](docs/procedures/documents-against-code.md), [버전](docs/procedures/versions.md), [디자인 캔버스](docs/procedures/design-canvas.md), [웹 SEO·GEO](docs/procedures/web-seo.md)가 있습니다.

kit은 앱 뼈대를 제공하지 않습니다. 새 프로젝트는 각 프레임워크의 공식 생성 도구로 만들고, kit의 설정 모듈을 적용하고, 버전은 검증 기록에서 고릅니다. 이전 버전에 있던 `kit create` 명령과 스타터는 제거했습니다.

## 에이전트 스킬

[`skill/threelight-kit/SKILL.md`](skill/threelight-kit/SKILL.md)를 `~/.claude/skills/threelight-kit/`(Claude Code), `~/.agents/skills/threelight-kit/`(Codex) 또는 `~/.gemini/config/skills/threelight-kit/`(Antigravity)에 복사합니다.

설치된 파일은 [`docs/START.md`](docs/START.md)를 가리키기만 하고, 에이전트는 그 문서를 매번 이 저장소에서 읽습니다. 그 뒤에는 "이 저장소 세팅해줘", "점검해줘", "여기서 뭐 하고 있었지", "이 버전 올려도 돼?"처럼 평소대로 말하면 됩니다. 디자인 캔버스가 있는 저장소에서는 "이 화면 다시 그려 줘", 공개 웹사이트가 있는 저장소에서는 "이 사이트 SEO 점검해 줘"도 됩니다.

## CLI

클론한 폴더에서 바로 실행하며 의존성이 없습니다.

| 명령 | 하는 일 |
| --- | --- |
| `kit check [폴더]` | 다섯 칸짜리 읽기 전용 보고서를 냅니다. 아무것도 바꾸지 않습니다 |
| `kit record [폴더]` | 프로젝트의 버전 조합을 보고 초안으로 출력합니다. `--url`은 양식이 채워진 새 Issue 주소를 한 줄로 냅니다. 아무것도 전송하지 않습니다 |
| `kit records` | 검증된 레코드를 고르는 순서대로 보여 줍니다. 알려진 결함과, 무엇으로 교체됐는지도 함께 나옵니다. 아무것도 바꾸지 않습니다 |
| `kit init <모듈>` | 설정 모듈을 현재 프로젝트에 적용합니다 |
| `kit design check [폴더]` | 디자인 캔버스 폴더가 형식에서 벗어난 곳을 알려 줍니다. 아무것도 바꾸지 않습니다 |
| `kit list` | 설정 모듈 목록을 보여줍니다 |

`kit check`의 다섯 칸은 다음과 같습니다.

| 칸 | 보는 것 |
| --- | --- |
| `work` | 미커밋 변경, stash, 워크트리, 미병합 브랜치 |
| `rules` | [기본값](docs/defaults.md)과 다른 것, 빠진 것 |
| `cleanup` | 병합된 브랜치, 닫을 워크트리, 참조를 찾지 못한 의존성, 아무도 import하지 않는 소스 파일, 링크 없는 문서 |
| `docs` | 문서에 적힌 링크, 경로, 명령, 환경 변수, 버전 중 실제와 다른 것 |
| `versions` | 검증 기록과의 차이, 고정된 Node를 거부하는 패키지, 맞지 않는 peer 의존성 |

여러 저장소가 든 폴더를 주면 전부 훑습니다. `--summary`는 저장소당 한 줄만 보여주고, `--target 이름@버전`은 그 버전으로 올릴 때 무엇이 막는지 보여줍니다. `--remove 경로 또는 패키지`는 그것을 지워도 되는지 판단할 근거를 보여줍니다. 누가 import하는지, 어디서 언급하는지, 함께 지울 것이 무엇인지입니다.

설정 모듈은 quality(포매터와 린터), typescript(tsconfig와 Vitest 설정), git(ignore 파일과 CI 워크플로), agents(`AGENTS.md`와 결정 기록 양식), design(저장소 안 디자인 캔버스의 뷰어와 빈 캔버스, 먼저 권하지 않음) 다섯 가지입니다.

[MIT 라이선스](LICENSE)
