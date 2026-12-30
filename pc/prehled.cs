// SlaveMobil.exe na PC: otevře appku SlaveMobil (její web verzi) ve vlastním okně. Sestavení je v README.md.
using System.ComponentModel;
using System.Diagnostics;

static class Prehled
{
    const string Url = "https://monstermarian.github.io/Slave_mobile/";

    static void Main()
    {
        try { Process.Start("chrome.exe", "--app=" + Url); }
        catch (Win32Exception) { Process.Start(Url); } // Chrome chybí: výchozí prohlížeč
    }
}
