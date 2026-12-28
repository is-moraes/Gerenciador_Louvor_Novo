package br.app.umsocorpo.retorno;

/* =====================================================================
   ServidorPonte — a "ponte" para os iPhones
   ---------------------------------------------------------------------
   Um servidor pequeno dentro do Android, no Wi-Fi da mesa:
     GET /                 a tela do Meu Retorno (os mesmos arquivos do app)
     GET /ponte/dados?c=   nomes e canais dos músicos (sem e-mail)
     GET /mesa?c=&n=       WebSocket: um "cano" direto até a mesa

   Segurança:
     • sem o código (c), só entrega os arquivos da tela;
     • só liga na mesa escolhida pelo técnico (não serve para ir a outro lugar);
     • não recebe senha, e-mail nem nada da internet; aceita só GET.
   Java puro (sem nada do Android), para poder ser testado no computador.
   ===================================================================== */

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

public class ServidorPonte {

    public interface Arquivos { InputStream abrir(String caminho) throws IOException; }
    public interface Discador { Socket ligar(String host, int porta, int esperaMs) throws IOException; }

    static final int MAX_IPHONES = 8;           // a mesa aceita cerca de 10 aparelhos no total
    static final int SILENCIO_MS = 20000;       // o app manda ALIVE a cada 1 s; 20 s calado = foi embora

    private final Arquivos arquivos;
    private final Discador discador;
    private volatile String codigo = "";
    private volatile String dados = "{}";
    private volatile String mesaHost = "";
    private volatile int mesaPorta = 80;

    private ServerSocket escuta;
    private ExecutorService fila;
    private volatile boolean ligado = false;
    private final Set<Socket> abertos = Collections.synchronizedSet(new HashSet<Socket>());
    private final Map<Socket, String> iphones = Collections.synchronizedMap(new HashMap<Socket, String>());

    public ServidorPonte(Arquivos arquivos, Discador discador) {
        this.arquivos = arquivos;
        this.discador = discador;
    }

    /** mesa = "192.168.1.50" ou "192.168.1.50:8080". Trocar de mesa derruba os iPhones, que voltam sozinhos na nova. */
    public void configurar(String mesa, String dadosJson, String codigoAcesso) {
        String host = mesa; int porta = 80;
        int p = mesa.lastIndexOf(':');
        if (p > 0) { host = mesa.substring(0, p); porta = Integer.parseInt(mesa.substring(p + 1)); }
        boolean trocou = ligado && !(host.equals(mesaHost) && porta == mesaPorta);
        mesaHost = host; mesaPorta = porta; dados = dadosJson; codigo = codigoAcesso;
        if (trocou) for (Socket s : copia(iphones.keySet())) fechar(s);
    }

    public synchronized int ligar(int portaPreferida) throws IOException {
        if (ligado) return escuta.getLocalPort();
        IOException erro = null;
        for (int porta = portaPreferida; porta < portaPreferida + 5; porta++) {
            ServerSocket s = new ServerSocket();
            try {
                s.setReuseAddress(true);
                s.bind(new InetSocketAddress(porta), 50);
                escuta = s; erro = null; break;
            } catch (IOException e) { erro = e; s.close(); }
        }
        if (erro != null) throw erro;
        fila = new ThreadPoolExecutor(0, 64, 30, TimeUnit.SECONDS, new SynchronousQueue<Runnable>());
        ligado = true;
        final ServerSocket minha = escuta;
        Thread t = new Thread(new Runnable() { @Override public void run() { aceitar(minha); } }, "ponte-escuta");
        t.setDaemon(true);
        t.start();
        return escuta.getLocalPort();
    }

    public synchronized void desligar() {
        ligado = false;
        try { if (escuta != null) escuta.close(); } catch (IOException e) { /* já fechou */ }
        for (Socket s : copia(abertos)) fechar(s);
        if (fila != null) fila.shutdownNow();
        fila = null;
    }

    public boolean estaLigado() { return ligado; }

    public List<String> conectados() { synchronized (iphones) { return new ArrayList<>(iphones.values()); } }

    /* ---------- por dentro ---------- */

    private static List<Socket> copia(Set<Socket> s) { synchronized (s) { return new ArrayList<>(s); } }
    private static void fechar(Socket s) { try { if (s != null) s.close(); } catch (IOException e) { /* ok */ } }

    private void aceitar(ServerSocket minha) {
        while (ligado) {
            final Socket s;
            try { s = minha.accept(); }
            catch (IOException e) { if (!ligado || minha.isClosed()) return; continue; }
            abertos.add(s);
            try {
                fila.execute(new Runnable() {
                    @Override public void run() {
                        try { atender(s); } catch (Exception e) { /* o celular fechou no meio */ }
                        finally { fechar(s); abertos.remove(s); }
                    }
                });
            } catch (RejectedExecutionException | NullPointerException e) { fechar(s); abertos.remove(s); }
        }
    }

    private void atender(Socket s) throws IOException {
        s.setSoTimeout(10000);
        s.setTcpNoDelay(true);
        InputStream in = s.getInputStream();
        OutputStream out = s.getOutputStream();
        String cab = lerCabecalho(in);
        if (cab == null) return;
        String[] linhas = cab.split("\r\n");
        String[] pedido = linhas[0].split(" ");
        if (pedido.length < 3 || !pedido[0].equals("GET")) { texto(out, 405, "Somente leitura."); return; }
        String alvo = pedido[1];
        int q = alvo.indexOf('?');
        String caminho = q < 0 ? alvo : alvo.substring(0, q);
        Map<String, String> args = argumentos(q < 0 ? "" : alvo.substring(q + 1));

        if (caminho.equals("/ponte/dados")) {
            if (!codigoCerto(args.get("c"))) { texto(out, 403, "Código inválido."); return; }
            responder(out, 200, "application/json; charset=utf-8", dados.getBytes(StandardCharsets.UTF_8));
        } else if (caminho.equals("/mesa")) {
            if (!codigoCerto(args.get("c"))) { texto(out, 403, "Código inválido."); return; }
            cano(s, in, out, linhas, args.get("n"));
        } else arquivo(out, caminho);
    }

    private static String lerCabecalho(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int fim = 0, c;
        while (fim < 4 && (c = in.read()) >= 0) {
            b.write(c);
            fim = (c == (fim % 2 == 0 ? '\r' : '\n')) ? fim + 1 : (c == '\r' ? 1 : 0);
            if (b.size() > 16384) return null;
        }
        return fim == 4 ? new String(b.toByteArray(), StandardCharsets.ISO_8859_1) : null;
    }

    private static Map<String, String> argumentos(String q) {
        Map<String, String> m = new HashMap<>();
        for (String par : q.split("&")) {
            int i = par.indexOf('=');
            if (i <= 0) continue;
            try { m.put(par.substring(0, i), URLDecoder.decode(par.substring(i + 1), "UTF-8")); }
            catch (Exception e) { /* argumento torto: ignora */ }
        }
        return m;
    }

    private boolean codigoCerto(String c) {
        return c != null && codigo.length() > 0
            && MessageDigest.isEqual(c.getBytes(StandardCharsets.UTF_8), codigo.getBytes(StandardCharsets.UTF_8));
    }

    private void arquivo(OutputStream out, String caminho) throws IOException {
        String nome = caminho.equals("/") ? "index.html" : caminho.substring(1);
        if (!nome.matches("[A-Za-z0-9_][A-Za-z0-9_.\\-]*(/[A-Za-z0-9_][A-Za-z0-9_.\\-]*)*") || nome.contains("..")) { texto(out, 404, "Não encontrado."); return; }
        byte[] corpo;
        try (InputStream f = arquivos.abrir(nome)) {
            if (f == null) { texto(out, 404, "Não encontrado."); return; }
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[16384]; int n;
            while ((n = f.read(buf)) > 0) b.write(buf, 0, n);
            corpo = b.toByteArray();
        } catch (IOException e) { texto(out, 404, "Não encontrado."); return; }
        if (nome.equals("index.html")) {
            // avisa a tela que ela está sendo aberta pela ponte (ver www/ponte.js)
            corpo = new String(corpo, StandardCharsets.UTF_8)
                .replaceFirst("<head>", "<head>\n  <script>window.PONTE=true;</script>\n  <meta name=\"apple-mobile-web-app-capable\" content=\"yes\">\n  <meta name=\"apple-mobile-web-app-status-bar-style\" content=\"black\">\n  <meta name=\"apple-mobile-web-app-title\" content=\"Meu Retorno\">")
                .getBytes(StandardCharsets.UTF_8);
        }
        responder(out, 200, tipo(nome), corpo);
    }

    private static String tipo(String n) {
        if (n.endsWith(".html")) return "text/html; charset=utf-8";
        if (n.endsWith(".js")) return "text/javascript; charset=utf-8";
        if (n.endsWith(".css")) return "text/css; charset=utf-8";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".svg")) return "image/svg+xml";
        if (n.endsWith(".woff2")) return "font/woff2";
        if (n.endsWith(".json")) return "application/json; charset=utf-8";
        if (n.endsWith(".mp3")) return "audio/mpeg";
        return "application/octet-stream";
    }

    private static void texto(OutputStream out, int status, String t) throws IOException {
        responder(out, status, "text/plain; charset=utf-8", t.getBytes(StandardCharsets.UTF_8));
    }

    private static void responder(OutputStream out, int status, String tipo, byte[] corpo) throws IOException {
        String nome = status == 200 ? "OK" : status == 403 ? "Forbidden" : status == 404 ? "Not Found" : status == 405 ? "Method Not Allowed" : "Service Unavailable";
        out.write(("HTTP/1.1 " + status + " " + nome + "\r\nContent-Type: " + tipo + "\r\nContent-Length: " + corpo.length
            + "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.ISO_8859_1));
        out.write(corpo);
        out.flush();
    }

    /* O WebSocket começa como um pedido HTTP comum. Repassamos o pedido para a mesa e, daí em
       diante, copiamos os bytes nos dois sentidos: é o iPhone falando com a própria mesa. */
    private void cano(final Socket s, InputStream in, OutputStream out, String[] linhas, String nome) throws IOException {
        StringBuilder p = new StringBuilder("GET / HTTP/1.1\r\nHost: " + mesaHost + (mesaPorta == 80 ? "" : ":" + mesaPorta) + "\r\n");
        boolean ws = false;
        for (int i = 1; i < linhas.length; i++) {
            String l = linhas[i], k = l.toLowerCase(java.util.Locale.ROOT);
            if (k.startsWith("host:") || k.startsWith("origin:") || k.startsWith("cookie:")) continue;
            if (k.startsWith("upgrade:") && k.contains("websocket")) ws = true;
            p.append(l).append("\r\n");
        }
        p.append("Origin: http://").append(mesaHost).append("\r\n\r\n");
        if (!ws) { texto(out, 405, "Só WebSocket."); return; }

        synchronized (iphones) {
            if (iphones.size() >= MAX_IPHONES) { texto(out, 503, "Limite de aparelhos."); return; }
            iphones.put(s, nome == null || nome.isEmpty() ? "iPhone" : nome.length() > 40 ? nome.substring(0, 40) : nome);
        }
        Socket m = null;
        try {
            m = discador.ligar(mesaHost, mesaPorta, 4000);
            abertos.add(m);
            m.setTcpNoDelay(true);
            m.getOutputStream().write(p.toString().getBytes(StandardCharsets.ISO_8859_1));
            m.getOutputStream().flush();
            s.setSoTimeout(SILENCIO_MS);
            final Socket mesa = m;
            Thread volta = new Thread(new Runnable() {
                @Override public void run() {
                    try { copiar(mesa.getInputStream(), s.getOutputStream()); } catch (IOException e) { /* caiu */ }
                    finally { fechar(s); fechar(mesa); }
                }
            }, "ponte-volta");
            volta.setDaemon(true);
            volta.start();
            copiar(in, m.getOutputStream());
        } catch (IOException e) {
            if (m == null) texto(out, 503, "A mesa não respondeu.");
        } finally {
            fechar(m); fechar(s);
            if (m != null) abertos.remove(m);
            iphones.remove(s);
        }
    }

    private static void copiar(InputStream de, OutputStream para) throws IOException {
        byte[] b = new byte[8192]; int n;
        while ((n = de.read(b)) >= 0) { para.write(b, 0, n); para.flush(); }
    }
}
