package br.app.umsocorpo.retorno;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

// Gerado pelo workflow do APK (copiado de app-android/nativo/).
// Registra os plugins próprios do app (Wi-Fi da mesa e atualização) antes de abrir a tela.
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(RedeMesaPlugin.class);
        registerPlugin(AtualizadorPlugin.class);
        registerPlugin(PontePlugin.class);
        super.onCreate(savedInstanceState);
    }

    // o Atualizador precisa saber se a tela está aberta (para abrir o instalador quando o download terminar)
    @Override
    public void onResume() {
        super.onResume();
        Atualizador.apareceu(this);
    }

    @Override
    public void onPause() {
        Atualizador.sumiu(this);
        super.onPause();
    }
}
