# GAC 업무 사이트

집행부가 쓰는 업무 사이트의 화면 코드입니다. GitHub Pages로 열립니다.

- 회칙, 매뉴얼, 할 일, 공지, 지시와 보고, 메시지는 이 저장소에 없습니다. Supabase에 저장되고 로그인한 집부만 볼 수 있습니다.
- `config.js`의 주소와 키는 공개용입니다. 접근은 `supabase/migrations`의 권한 규칙이 막습니다. `service_role`이나 `sb_secret_` 키는 절대 올리지 마세요.
- 부원 명부, 자료 묶음 파일(`*bundle*.json`), 초대 링크도 올리지 마세요.

| 파일 | 내용 |
|---|---|
| `app.js`, `forms.js` | 주차별 업무, 양식, 장소 지도, 회칙, 매뉴얼 |
| `club.js` | 로그인, 공지, 지시와 보고, 메시지, 집부 관리 |
| `supabase/migrations` | 표와 권한 규칙 |
| `supabase/functions/account` | 초대 링크로 가입, 비밀번호 새로 만들기 |
