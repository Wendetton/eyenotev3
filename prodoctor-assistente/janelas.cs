using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

// Painel que aparece por cima sem roubar o foco: o cursor continua na evolução.
public class QuietForm : Form {
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams {
    get { CreateParams p = base.CreateParams; p.ExStyle |= 0x08000000 | 0x00000080 | 0x00000008; return p; }
  }
}

// Recebe as teclas de atalho globais.
public class HotkeyWindow : NativeWindow {
  [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h, int id, uint mod, uint vk);
  [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h, int id);
  public event Action<int> Pressed;
  public HotkeyWindow() { CreateHandle(new CreateParams()); }
  public bool Add(int id, bool ctrl, bool shift, Keys key) { return RegisterHotKey(Handle, id, (ctrl ? 2u : 0u) | (shift ? 4u : 0u) | 0x4000u, (uint)key); }
  public void Remove(int id) { UnregisterHotKey(Handle, id); }
  protected override void WndProc(ref Message m) {
    if (m.Msg == 0x0312 && Pressed != null) Pressed(m.WParam.ToInt32());
    base.WndProc(ref m);
  }
}

public static class Win {
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }

  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] i, int size);

  public static int Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return (int)p; }
  public static Rectangle Bounds(IntPtr h) { RECT r; GetWindowRect(h, out r); return Rectangle.FromLTRB(r.L, r.T, r.R, r.B); }

  // Shift, Ctrl, Alt ou a própria tecla ainda apertados mudariam o Ctrl+V.
  public static bool WaitKeysUp(Keys key, int ms) {
    int[] keys = { 0x10, 0x11, 0x12, 0x5B, 0x5C, (int)key };
    for (int t = 0; t < ms; t += 20) {
      bool down = false;
      foreach (int k in keys) if ((GetAsyncKeyState(k) & 0x8000) != 0) down = true;
      if (!down) return true;
      System.Threading.Thread.Sleep(20);
    }
    return false;
  }
  static INPUT Key(ushort vk, uint flags) { INPUT i = new INPUT(); i.type = 1; i.u.ki.vk = vk; i.u.ki.flags = flags; return i; }
  public static bool CtrlV() {
    INPUT[] a = { Key(0x11, 0), Key(0x56, 0), Key(0x56, 2), Key(0x11, 2) };
    return SendInput((uint)a.Length, a, Marshal.SizeOf(typeof(INPUT))) == a.Length;
  }
}
