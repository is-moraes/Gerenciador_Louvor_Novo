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
- **Tela do retorno:** canais um embaixo do outro, cada um com o fader deitado na largura toda (só mexe pegando
  a capa do fader), medidor de sinal (mensagens `VU2^` da mesa), M (mudo), ajuste fino (−3/−1/0 dB/+1/+3),
  pan (só quando o AUX é estéreo), cor e "fixar no topo". O volume geral fica fixo embaixo, com DIM (−20 dB).
  No alto: **Cena** (guarda e volta o mix do músico; fica no celular), **REC** e ⚙ (tamanho das faixas
  Compacto/Médio/Grande, medidores, deitar a tela, gravações, técnico, trocar mesa). O cadeado trava a tela
  (toque trava, segurar destrava).
- **Gravar o retorno** (`www/gravador.js`): a Ui24R não manda áudio pelo Wi-Fi e a gravação de 2 canais dela só grava
  o master, então o app grava o que entra no celular — por cabo (receptor do in-ear/fone dividido com um Y numa
  interface USB-C ou adaptador com entrada de microfone) ou pelo microfone. Salva em pedaços de 4 s na pasta
  interna do app (AAC .m4a, ou Opus .webm), e "Enviar" abre o Compartilhar do Android. O workflow acrescenta as
  permissões RECORD_AUDIO e MODIFY_AUDIO_SETTINGS no AndroidManifest.
- `ferramentas/mesa-simulada.js`: Ui24R de mentira para testar no PC, com medidores de sinal e AUX 7+8 em estéreo (`npm install` e depois `npm run mesa-simulada`;
  abra `www/index.html` no Chrome e conecte em `127.0.0.1:8080`).
- `ferramentas/debug.keystore.b64`: NÃO é mais usada (na prática nunca foi: cada compilação saía com uma chave nova). Desde 12/2026 os dois apps são assinados com a chave permanente calculada do secret `APK_UM_SO_CORPO` (`.github/scripts/chave_apk.py`), para cada versão instalar por cima da anterior.

## Wi-Fi da mesa com os dados móveis ligados
O Wi-Fi da mesa não tem internet, e com os dados móveis ligados o Android
manda o tráfego pela operadora (o app não acha a mesa). O plugin próprio
`nativo/RedeMesaPlugin.java` resolve: pede ao Android "um Wi-Fi, mesmo sem
internet" e prende o app nele. As chamadas à internet (login, perfil, enviar
canais) saem pelos dados móveis por um instante (`www/rede.js` →
`Rede.comInternet`), e a conexão com a mesa continua no Wi-Fi.
O workflow do APK copia `nativo/*.java` para o projeto Android (o
`MainActivity.java` daqui registra o plugin) e acrescenta as permissões
ACCESS_NETWORK_STATE e CHANGE_NETWORK_STATE.
