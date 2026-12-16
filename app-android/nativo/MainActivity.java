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
        super.onCreate(savedInstanceState);
    }
}
