# 교실 롤링페이퍼

링크 하나로 반 친구들이 3D 교실에 모여 칠판에 한마디씩 남기는 웹 서비스입니다. 가입과 설치 없이 브라우저에서 바로 씁니다.

바로 써 보기 https://gyosil.jinmiri-dev.workers.dev

## 할 수 있는 것

- 교실을 만들면 초대 링크가 나오고, 링크를 받은 친구는 이름과 캐릭터만 정하고 들어옵니다. 한 교실에 40명까지 들어옵니다.
- 칠판에 글과 그림을 남깁니다. 남긴 내용은 교실을 나갔다 와도 그대로 있습니다.
- 캐릭터는 머리 모양 10가지, 옷 7가지, 안경과 모자를 고르고 얼굴을 직접 그릴 수도 있습니다. 들어온 뒤에도 메뉴에서 바꿉니다.
- 의자에 앉고, 손을 들고, 박수를 치고, 춤을 춥니다. 춤은 네 가지이고 동작마다 효과음이 납니다.
- 소원 나무에 쪽지를 달고, 사진을 찍어 뒤 게시판에 붙입니다.
- 방장은 교실 이름과 급훈을 바꾸고, 교실 TV에 유튜브 영상이나 찍은 사진을 띄우고, 칠판을 지우거나 친구를 내보낼 수 있습니다.

## 만든 방식

화면은 Three.js r180으로 그렸습니다. 번들러 없이 브라우저가 `public` 폴더의 파일을 그대로 읽습니다. 캐릭터와 교실은 모델 파일 없이 코드로 도형을 조합해 만들었고, 효과음도 소리 파일 없이 Web Audio로 합성합니다.

서버는 Cloudflare Workers 한 개입니다. 교실 하나가 Durable Object 하나이고, 칠판 글과 소원과 사진은 그 안의 SQLite에 저장합니다. 실시간 통신은 WebSocket이며, 아무도 움직이지 않을 때는 서버가 잠들도록 Hibernation API를 썼습니다. 무료 요금제 안에서 돌아가도록 위치 전송 횟수를 줄였습니다.

| 경로 | 내용 |
| --- | --- |
| `public/js/main.js` | 입력, 화면 전환, 서버와 주고받는 메시지 처리 |
| `public/js/avatar.js` | 캐릭터 모양과 동작 |
| `public/js/world.js` | 교실 |
| `public/js/board.js` | 칠판 글과 그림 |
| `public/js/things.js` | 소원 나무, 사진 게시판, TV |
| `public/js/sound.js` | 효과음 |
| `public/js/shared.js` | 화면과 서버가 함께 쓰는 한도와 입력 검사 |
| `src/worker.js` | 서버(교실, 통계) |
| `tools/sim.mjs` | 가짜 접속 30명으로 서버를 검사하는 도구 |

## 내 컴퓨터에서 돌리기

Node.js 22 이상이 필요합니다.

```
npm install
npm run dev
```

http://localhost:8787 을 엽니다.

테스트는 두 가지입니다. 통합 테스트는 개발 서버를 띄워 둔 채로 실행합니다.

```
npm test
npm run sim
```

## 배포

Cloudflare 계정에 로그인한 뒤 배포합니다. 무료 요금제로 충분합니다.

```
npx wrangler login
npm run deploy
```

## 라이선스

이 저장소의 코드는 MIT License를 따릅니다. 전문은 `LICENSE` 파일에 있습니다. 아래 라이브러리와 글꼴은 각자의 라이선스를 따릅니다.

## 가져다 쓴 것

- [three.js](https://threejs.org) MIT License. 사본은 `public/vendor/three.LICENSE.txt`에 있습니다.
- [Gaegu 글꼴](https://fonts.google.com/specimen/Gaegu) SIL Open Font License 1.1. 사본은 `public/vendor/gaegu/LICENSE.txt`에 있습니다.
