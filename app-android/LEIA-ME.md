# App Meu Retorno (Um Só Corpo)

App Android para cada músico controlar o próprio retorno (AUX) na mesa Soundcraft Ui24R pelo Wi-Fi.

- O código do app fica em `www/` (HTML, CSS e JS). O Capacitor transforma essa pasta em APK.
- O APK é gerado pelo GitHub Actions (`.github/workflows/apk-meu-retorno.yml`) e publicado em **Releases**.
  Ele só é gerado quando algo muda dentro de `app-android/`. Mudanças no front, gerenciador, admin e separador não disparam nada.
- O PIN do técnico é criado pelo líder no `gerenciador.html` (Configuração → App Meu Retorno).
  O gerenciador grava só o resumo SHA-256 do PIN em `ministerios/{id}.retorno.pinHash`.
  A receita do resumo (`umsocorpo-retorno:{id}:{pin}`) precisa ser igual em `www/ministerio.js` e no gerenciador.
- `ferramentas/mesa-simulada.js`: Ui24R de mentira para testar no PC (`npm install` e depois `npm run mesa-simulada`;
  abra `www/index.html` no Chrome e conecte em `127.0.0.1:8080`).
- `ferramentas/debug.keystore.b64`: chave fixa de assinatura do APK (para cada versão instalar por cima da anterior).
