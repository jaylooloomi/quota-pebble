// Report only whether the foreground window covers the notch's monitor.
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
class NotchFullscreen {
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int left,top,right,bottom; }
  [StructLayout(LayoutKind.Sequential)] struct Info { public int size; public Rect screen,work; public uint flags; }
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h,uint flags);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m,ref Info info);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Rect r);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder s,int length);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  static bool Covered(IntPtr owner) {
    IntPtr fg=GetForegroundWindow();
    if(fg==IntPtr.Zero||fg==owner)return false;
    var name=new StringBuilder(128);
    GetClassName(fg,name,128);
    if(name.ToString()=="Progman"||name.ToString()=="WorkerW")return false;
    var info=new Info();info.size=Marshal.SizeOf(typeof(Info));
    Rect r;
    if(!GetMonitorInfo(MonitorFromWindow(owner,2),ref info)||!GetWindowRect(fg,out r))return false;
    Rect s=info.screen;
    if(IsZoomed(fg)&&(r.left<s.left||r.top<s.top))return false;
    return r.left<=s.left&&r.top<=s.top&&r.right>=s.right&&r.bottom>=s.bottom;
  }
  static void Main(string[] args) {
    SetProcessDPIAware();
    var owner=new IntPtr(long.Parse(args[0]));
    bool previous=false;
    while(IsWindow(owner)){
      bool next=Covered(owner);
      if(previous!=next){Console.WriteLine(next?"1":"0");previous=next;}
      Thread.Sleep(350);
    }
  }
}
