# App Meu Retorno (Um Só Corpo)

App Android para cada músico controlar o próprio retorno (AUX) na mesa Soundcraft Ui24R pelo Wi-Fi.

- O código do app fica em `www/` (HTML, CSS e JS). O Capacitor transforma essa pasta em APK.
- O APK é gerado pelo GitHub Actions (`.github/workflows/apk-meu-retorno.yml`) e publicado em **Releases**.
  Ele só é gerado quando algo muda dentro de `app-android/`. Mudanças no front, gerenciador, admin e separador não disparam nada.
- **Login:** cada pessoa entra com o próprio e-mail e senha (Firebase Authentication), pela função do site
  `netlify/functions/retorno.mjs` (`/api/retorno`). No primeiro acesso ela cria a senha e confirma o e-mail.
- **Quem mexe em quê:** no `gerenciador.html` (Configuração → Retorno), o líder ou quem tem a área **Mesa de som**
  cadastra cada músico (nome, e-mail, AUX, canais e se pode mexer no volume geral). Fica em
  `ministerios/{id}/retorno_musicos/{email}` e `retorno_convites/{email}`.
- **Técnico** (líder ou área Mesa de som): no app, ⚙️ Técnico → *Enviar canais e retornos* grava os nomes reais
  da mesa em `ministerios/{id}/retorno/canais`, que o gerenciador usa para montar as opções. Também dá para
  abrir o retorno de qualquer músico para testar.
- **Sem internet:** a sessão e a configuração ficam guardadas no aparelho; no Wi-Fi da mesa o app funciona com
  a última configuração baixada e atualiza quando tiver internet.
- O portal dos membros (`front.html`) mostra o botão **Meu Retorno** quando o ministério tem músicos cadastrados.
  Ele abre o app pelo endereço `meuretorno://` (adicionado no AndroidManifest pelo workflow) ou baixa o APK.
- `ferramentas/mesa-simulada.js`: Ui24R de mentira para testar no PC (`npm install` e depois `npm run mesa-simulada`;
  abra `www/index.html` no Chrome e conecte em `127.0.0.1:8080`).
- `ferramentas/debug.keystore.b64`: chave fixa de assinatura do APK (para cada versão instalar por cima da anterior).
