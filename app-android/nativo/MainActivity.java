package br.app.umsocorpo.retorno;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

// Gerado pelo workflow do APK (copiado de app-android/nativo/).
// Registra o plugin próprio do app antes de abrir a tela.
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(RedeMesaPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
