// The setup window, in the EG look: near-black surfaces, one orange accent, EG Tessel type.
// Light, dark and high contrast follow Windows. Everything is laid out in 96-dpi units times Theme.Scale.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace PMTSetup
{
    static class Theme
    {
        public static Color Window, Panel, Raised, Field, Line, Border, BorderHover, Text, Text2, Text3;
        public static Color Accent, AccentHover, AccentPressed, OnAccent, AccentText, Good, Warn, Bad;
        public static Color RaisedHover, RaisedPressed, GhostHover, GhostPressed;
        public static bool Dark = true, Contrast;
        public static float Scale = 1;
        public static Font Caption, Body, Strong, Subtitle, Title, Mono, Icons;

        static readonly PrivateFontCollection fonts = new PrivateFontCollection();

        [DllImport("gdi32.dll")]
        static extern IntPtr AddFontMemResourceEx(IntPtr data, uint size, IntPtr reserved, ref uint count);

        public static int S(double v) { return (int)Math.Round(v * Scale); }

        public static void Init(string force, float scale)
        {
            if (scale > 0) Scale = scale;
            else using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) Scale = g.DpiX / 96f;

            Contrast = force == "contrast" || (force == null && SystemInformation.HighContrast);
            if (force == "light") Dark = false;
            else if (force == "dark") Dark = true;
            else Dark = !AppsUseLightTheme();

            if (Contrast) UseContrast();
            else if (Dark)
            {
                Window = Hex(0x151517); Panel = Hex(0x1a1a1d); Raised = Hex(0x242428); Field = Hex(0x111113);
                Line = Hex(0x26262a); Border = Hex(0x35353b); Text = Hex(0xe6e6ea); Text2 = Hex(0xa0a0aa); Text3 = Hex(0x74747e);
                Accent = Hex(0xff7a3d); AccentHover = Hex(0xff8f5b);
                Good = Hex(0x56c28a); Warn = Hex(0xf0b13c); Bad = Hex(0xff6b5e);
                GhostHover = Blend(Window, Color.White, 0.06); GhostPressed = Blend(Window, Color.White, 0.10);
            }
            else
            {
                Window = Hex(0xeeeef1); Panel = Hex(0xf6f6f8); Raised = Hex(0xffffff); Field = Hex(0xffffff);
                Line = Hex(0xe0e0e5); Border = Hex(0xd0d0d7); Text = Hex(0x1d1d22); Text2 = Hex(0x5a5a64); Text3 = Hex(0x85858f);
                Accent = Darker(Hex(0xff7a3d), 1.08); AccentHover = Darker(Accent, 1.08);
                Good = Hex(0x1f8a53); Warn = Hex(0xb26a00); Bad = Hex(0xcf3527);
                GhostHover = Blend(Window, Color.Black, 0.05); GhostPressed = Blend(Window, Color.Black, 0.09);
            }
            if (!Contrast)
            {
                Color ink = Hex(0x17120f);
                OnAccent = ContrastRatio(ink, Accent) >= ContrastRatio(Color.White, Accent) ? ink : Color.White;
                AccentPressed = Blend(Accent, Color.Black, 0.12);
                BorderHover = Blend(Border, Text, 0.18);
                RaisedHover = Blend(Raised, Text, 0.07);
                RaisedPressed = Blend(Raised, Text, 0.12);
                AccentText = Accent;
                for (int i = 0; i < 12 && ContrastRatio(AccentText, Window) < 4.5; i++)
                    AccentText = Dark ? Lighter(AccentText, 1.08) : Darker(AccentText, 1.08);
            }
            LoadFonts();
        }

        static void UseContrast()
        {
            Window = SystemColors.Window; Panel = SystemColors.Window; Raised = SystemColors.Control; Field = SystemColors.Window;
            Line = SystemColors.WindowText; Border = SystemColors.WindowText; BorderHover = SystemColors.Highlight;
            Text = SystemColors.WindowText; Text2 = SystemColors.WindowText; Text3 = SystemColors.GrayText;
            Accent = SystemColors.Highlight; AccentHover = SystemColors.Highlight; AccentPressed = SystemColors.Highlight;
            OnAccent = SystemColors.HighlightText; AccentText = SystemColors.HotTrack;
            Good = SystemColors.WindowText; Warn = SystemColors.WindowText; Bad = SystemColors.WindowText;
            RaisedHover = SystemColors.Control; RaisedPressed = SystemColors.Control;
            GhostHover = SystemColors.Window; GhostPressed = SystemColors.Window;
            Dark = Luminance(Window) < 0.5;
        }

        static bool AppsUseLightTheme()
        {
            try
            {
                using (RegistryKey k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"))
                {
                    object v = k == null ? null : k.GetValue("AppsUseLightTheme");
                    return v is int && (int)v != 0;
                }
            }
            catch { return false; }
        }

        static void LoadFonts()
        {
            FontFamily regular = LoadFamily("EGTessel-Regular.ttf", "EG Tessel");
            FontFamily semi = LoadFamily("EGTessel-SemiBold.ttf", "EG Tessel SemiBold");
            Caption = Make(regular, "Segoe UI", 11, FontStyle.Regular);
            Body = Make(regular, "Segoe UI", 13, FontStyle.Regular);
            Strong = Make(semi, "Segoe UI Semibold", 13, FontStyle.Regular);
            Subtitle = Make(semi, "Segoe UI Semibold", 15, FontStyle.Regular);
            Title = Make(semi, "Segoe UI Semibold", 20, FontStyle.Regular);
            Mono = new Font(Installed("Cascadia Mono") ? "Cascadia Mono" : "Consolas", 12.5f * Scale, FontStyle.Regular, GraphicsUnit.Pixel);
            Icons = new Font(Installed("Segoe Fluent Icons") ? "Segoe Fluent Icons" : "Segoe MDL2 Assets", 14 * Scale, FontStyle.Regular, GraphicsUnit.Pixel);
        }

        static Font Make(FontFamily family, string fallback, float px, FontStyle style)
        {
            if (family != null) return new Font(family, px * Scale, style, GraphicsUnit.Pixel);
            return new Font(fallback, px * Scale, style, GraphicsUnit.Pixel);
        }

        static bool Installed(string name)
        {
            using (var all = new InstalledFontCollection())
                foreach (FontFamily f in all.Families) if (f.Name == name) return true;
            return false;
        }

        static FontFamily LoadFamily(string resource, string family)
        {
            try
            {
                using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream(resource))
                {
                    if (s == null) return null;
                    var data = new byte[s.Length];
                    int read = 0;
                    while (read < data.Length) { int n = s.Read(data, read, data.Length - read); if (n <= 0) break; read += n; }
                    IntPtr mem = Marshal.AllocCoTaskMem(data.Length);   // kept for the life of the program, as GDI needs
                    Marshal.Copy(data, 0, mem, data.Length);
                    fonts.AddMemoryFont(mem, data.Length);
                    uint count = 0;
                    AddFontMemResourceEx(mem, (uint)data.Length, IntPtr.Zero, ref count);   // so labels (GDI) can use it too
                }
                foreach (FontFamily f in fonts.Families) if (f.Name == family) return f;
            }
            catch { }
            return null;
        }

        public static Color Hex(int rgb) { return Color.FromArgb((rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255); }

        public static Color Blend(Color a, Color b, double t)
        {
            return Color.FromArgb((int)Math.Round(a.R + (b.R - a.R) * t), (int)Math.Round(a.G + (b.G - a.G) * t), (int)Math.Round(a.B + (b.B - a.B) * t));
        }

        static Color Darker(Color c, double f) { return Color.FromArgb((int)Math.Round(c.R / f), (int)Math.Round(c.G / f), (int)Math.Round(c.B / f)); }
        static Color Lighter(Color c, double f) { return Blend(c, Color.White, 1 - 1 / f); }

        static double Channel(int v) { double c = v / 255.0; return c <= 0.03928 ? c / 12.92 : Math.Pow((c + 0.055) / 1.055, 2.4); }
        static double Luminance(Color c) { return 0.2126 * Channel(c.R) + 0.7152 * Channel(c.G) + 0.0722 * Channel(c.B); }

        public static double ContrastRatio(Color a, Color b)
        {
            double la = Luminance(a), lb = Luminance(b);
            return (Math.Max(la, lb) + 0.05) / (Math.Min(la, lb) + 0.05);
        }

        public static GraphicsPath Round(RectangleF r, float radius)
        {
            var p = new GraphicsPath();
            float d = Math.Min(radius * 2, Math.Min(r.Width, r.Height));
            if (d <= 0.5f) { p.AddRectangle(r); return p; }
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        public static string Glyph(string name)
        {
            switch (name)
            {
                case "check": return "\uE73E";
                case "warning": return "\uE7BA";
                case "error": return "\uEA39";
                case "info": return "\uE946";
                default: return "";
            }
        }
    }

    /// <summary>Push, accent, ghost and link buttons with every state drawn, keeping a real Button for keyboard and screen readers.</summary>
    class EgButton : Button
    {
        public enum Kinds { Push, Accent, Ghost }
        public readonly Kinds Kind;
        bool hover, down;

        public EgButton(string text, Kinds kind)
        {
            Kind = kind;
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            Font = kind == Kinds.Accent ? Theme.Strong : Theme.Body;
            UseMnemonic = false;
            Height = Theme.S(30);
            SetText(text);
        }

        public void SetText(string text)
        {
            Text = text;
            AccessibleName = text;
            Width = Math.Max(Theme.S(kindMin()), TextRenderer.MeasureText(text, Font, Size.Empty, TextFormatFlags.NoPrefix).Width + Theme.S(30));
        }

        int kindMin() { return Kind == Kinds.Ghost ? 64 : 88; }

        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; down = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) { if (e.Button == MouseButtons.Left) { down = true; Invalidate(); } base.OnMouseDown(e); }
        protected override void OnMouseUp(MouseEventArgs e) { down = false; Invalidate(); base.OnMouseUp(e); }
        protected override void OnEnabledChanged(EventArgs e) { hover = down = false; Invalidate(); base.OnEnabledChanged(e); }
        protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
        protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Parent != null ? Parent.BackColor : Theme.Window);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Color fill, edge, fore;
            bool on = Enabled;
            if (Kind == Kinds.Accent)
            {
                fill = !on ? Theme.Blend(Theme.Raised, Theme.Accent, 0.25) : down ? Theme.AccentPressed : hover ? Theme.AccentHover : Theme.Accent;
                edge = fill;
                fore = on ? Theme.OnAccent : Theme.Text3;
            }
            else if (Kind == Kinds.Push)
            {
                fill = !on ? Theme.Raised : down ? Theme.RaisedPressed : hover ? Theme.RaisedHover : Theme.Raised;
                edge = on && hover ? Theme.BorderHover : Theme.Border;
                fore = on ? Theme.Text : Theme.Text3;
            }
            else
            {
                fill = !on ? Color.Empty : down ? Theme.GhostPressed : hover ? Theme.GhostHover : Color.Empty;
                edge = Theme.Contrast && hover ? Theme.Border : fill;
                fore = !on ? Theme.Text3 : hover ? Theme.Text : Theme.Text2;
            }
            float r = Theme.S(6);
            var box = new RectangleF(0.5f, 0.5f, Width - 1, Height - 1);
            using (GraphicsPath path = Theme.Round(box, r))
            {
                if (!fill.IsEmpty) using (var b = new SolidBrush(fill)) g.FillPath(b, path);
                if (!edge.IsEmpty) using (var p = new Pen(edge, 1)) g.DrawPath(p, path);
            }
            if (Focused && ShowFocusCues)
            {
                // keyboard focus: an accent frame; on the accent button an inner ring in the text colour
                float w = Math.Max(1.5f, Theme.Scale * 1.5f);
                if (Kind == Kinds.Accent)
                    using (GraphicsPath ring = Theme.Round(new RectangleF(2.5f, 2.5f, Width - 5, Height - 5), r - 2))
                    using (var p = new Pen(Theme.OnAccent, w)) g.DrawPath(p, ring);
                else
                    using (GraphicsPath ring = Theme.Round(new RectangleF(w / 2, w / 2, Width - w, Height - w), r))
                    using (var p = new Pen(Theme.Accent, w)) g.DrawPath(p, ring);
            }
            TextRenderer.DrawText(g, Text, Font, ClientRectangle, fore,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix);
        }
    }

    class EgCheck : CheckBox
    {
        bool hover;

        public EgCheck(string text)
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            Font = Theme.Body;
            Text = text;
            UseMnemonic = false;
            AutoSize = false;
            Size = new Size(Theme.S(28) + TextRenderer.MeasureText(text, Font, Size.Empty, TextFormatFlags.NoPrefix).Width, Theme.S(26));
        }

        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
        protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Parent != null ? Parent.BackColor : Theme.Window);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float s = Theme.S(16), x = Theme.S(3), y = (Height - s) / 2f;
            var box = new RectangleF(x + 0.5f, y + 0.5f, s - 1, s - 1);
            using (GraphicsPath path = Theme.Round(box, Theme.S(4)))
            {
                if (Checked)
                {
                    using (var b = new SolidBrush(Enabled ? (hover ? Theme.AccentHover : Theme.Accent) : Theme.Text3)) g.FillPath(b, path);
                    using (var p = new Pen(Theme.OnAccent, Math.Max(1.4f, 1.6f * Theme.Scale)))
                    {
                        p.StartCap = LineCap.Round; p.EndCap = LineCap.Round; p.LineJoin = LineJoin.Round;
                        g.DrawLines(p, new[] {
                            new PointF(x + s * 0.25f, y + s * 0.52f),
                            new PointF(x + s * 0.43f, y + s * 0.70f),
                            new PointF(x + s * 0.76f, y + s * 0.32f) });
                    }
                }
                else
                {
                    using (var b = new SolidBrush(Theme.Field)) g.FillPath(b, path);
                    using (var p = new Pen(Enabled && hover ? Theme.Accent : Theme.Border, 1)) g.DrawPath(p, path);
                }
            }
            if (Focused && ShowFocusCues)
                using (GraphicsPath ring = Theme.Round(new RectangleF(x - 2.5f, y - 2.5f, s + 5, s + 5), Theme.S(6)))
                using (var p = new Pen(Theme.Accent, Math.Max(1.5f, 1.5f * Theme.Scale))) g.DrawPath(p, ring);
            var text = new Rectangle((int)(x + s + Theme.S(9)), 0, Width - (int)(x + s + Theme.S(9)), Height);
            TextRenderer.DrawText(g, Text, Font, text, Enabled ? Theme.Text : Theme.Text3,
                TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix);
        }
    }

    class EgProgress : Control
    {
        double value;
        public EgProgress()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            AccessibleRole = AccessibleRole.ProgressBar;
            AccessibleName = "Progress";
            Height = Theme.S(4);
        }
        public double Value
        {
            get { return value; }
            set { this.value = Math.Max(0, Math.Min(1, value)); AccessibleDescription = Math.Round(this.value * 100) + " %"; Invalidate(); }
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Parent != null ? Parent.BackColor : Theme.Panel);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float r = Height / 2f;
            using (GraphicsPath track = Theme.Round(new RectangleF(0, 0, Width - 0.01f, Height), r))
            using (var b = new SolidBrush(Theme.Contrast ? Theme.Window : Theme.Border)) { g.FillPath(b, track); if (Theme.Contrast) using (var p = new Pen(Theme.Text)) g.DrawPath(p, track); }
            float w = (float)(Width * value);
            if (w >= 1)
                using (GraphicsPath bar = Theme.Round(new RectangleF(0, 0, w, Height), r))
                using (var b = new SolidBrush(Theme.Accent)) g.FillPath(b, bar);
        }
    }

    /// <summary>The Tessel M: an orange M cut into facets, on a dark tile (same geometry as branding/icon.svg).</summary>
    class Logo : Control
    {
        static readonly PointF[] M = {
            new PointF(112, 388), new PointF(112, 124), new PointF(178, 124), new PointF(256, 246), new PointF(334, 124), new PointF(400, 124),
            new PointF(400, 388), new PointF(340, 388), new PointF(340, 232), new PointF(256, 356), new PointF(172, 232), new PointF(172, 388) };

        public Logo(int size)
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
            Size = new Size(size, size);
            AccessibleRole = AccessibleRole.Graphic;
            AccessibleName = Product.Name;
            TabStop = false;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Parent != null ? Parent.BackColor : Theme.Window);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            float k = Width / 512f;
            g.ScaleTransform(k, k);
            using (GraphicsPath tile = Theme.Round(new RectangleF(0, 0, 512, 512), 116))
            using (var b = new SolidBrush(Theme.Hex(0x17120f))) g.FillPath(b, tile);
            using (GraphicsPath ring = Theme.Round(new RectangleF(5, 5, 502, 502), 111))
            using (var p = new Pen(Color.FromArgb(Theme.Dark ? 26 : 0, 255, 255, 255), 10)) g.DrawPath(p, ring);
            using (var b = new SolidBrush(Theme.Hex(0xff7a3d))) g.FillPolygon(b, M);
            using (var p = new Pen(Theme.Hex(0x17120f), Math.Max(7, 1.2f / k)))
            {
                p.StartCap = LineCap.Round; p.EndCap = LineCap.Round; p.LineJoin = LineJoin.Round;
                g.DrawLine(p, 112, 388, 178, 124);
                g.DrawLine(p, 400, 388, 334, 124);
                g.DrawLines(p, new[] { new PointF(172, 232), new PointF(256, 246), new PointF(340, 232) });
            }
        }
    }

    /// <summary>A rounded card (panel colour, hairline edge) or a plain area that paints its own background.</summary>
    class Card : Panel
    {
        public Color Edge;
        public float Radius;
        public Color Outside;

        public Card(Color fill, Color edge, float radius, Color outside)
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            BackColor = fill; Edge = edge; Radius = radius; Outside = outside;
        }

        protected override void OnPaintBackground(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Outside);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (GraphicsPath path = Theme.Round(new RectangleF(0.5f, 0.5f, Width - 1, Height - 1), Radius))
            {
                using (var b = new SolidBrush(BackColor)) g.FillPath(b, path);
                if (!Edge.IsEmpty) using (var p = new Pen(Edge, 1)) g.DrawPath(p, path);
            }
        }
    }

    /// <summary>A Segoe Fluent icon in a status colour. Decorative: the words beside it carry the meaning.</summary>
    class Glyph : Control
    {
        readonly string glyph;
        public Glyph(string name, Color color)
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
            glyph = Theme.Glyph(name);
            ForeColor = color;
            Size = new Size(Theme.S(18), Theme.S(18));
            AccessibleRole = AccessibleRole.None;
            TabStop = false;
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.Clear(Parent != null ? Parent.BackColor : Theme.Window);
            TextRenderer.DrawText(e.Graphics, glyph, Theme.Icons, ClientRectangle, ForeColor,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.SingleLine);
        }
    }

    class MainForm : Form
    {
        readonly Options o;
        readonly Paths paths;
        internal Facts Facts;
        internal int ExitCode;

        readonly Panel body, foot;
        Label status;
        EgProgress bar;
        EgButton primary, cancel;
        Panel helpersBox;
        bool busy;

        const int W = 580, H = 470, FOOT = 64, PAD = 28;

        [DllImport("dwmapi.dll")]
        static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

        public MainForm(Options options, Paths p) : this(options, p, null) { }

        internal MainForm(Options options, Paths p, Facts facts)
        {
            o = options; paths = p;
            Facts = facts ?? Facts.Read(p);
            Text = o.Uninstall ? "Uninstall " + Product.Name : Product.Name + " Setup";
            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Theme.Window;
            ForeColor = Theme.Text;
            Font = Theme.Body;
            ClientSize = new Size(Theme.S(W), Theme.S(H));
            try { Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location); } catch { }

            foot = new Card(Theme.Panel, Color.Empty, 0, Theme.Panel);
            foot.Dock = DockStyle.Bottom;
            foot.Height = Theme.S(FOOT);
            foot.Paint += delegate (object s, PaintEventArgs e) { using (var pen = new Pen(Theme.Line)) e.Graphics.DrawLine(pen, 0, 0, foot.Width, 0); };
            body = new Panel { Dock = DockStyle.Fill, BackColor = Theme.Window };
            Controls.Add(body);
            Controls.Add(foot);

            if (o.Uninstall) ShowUninstall(); else ShowWelcome();
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            try
            {
                int dark = Theme.Dark ? 1 : 0;
                DwmSetWindowAttribute(Handle, 20, ref dark, 4);   // dark title bar (Windows 10 2004 and later)
                if (!Theme.Contrast)
                {
                    int caption = ColorTranslator.ToWin32(Theme.Panel), text = ColorTranslator.ToWin32(Theme.Text);
                    DwmSetWindowAttribute(Handle, 35, ref caption, 4);   // caption colour (Windows 11)
                    DwmSetWindowAttribute(Handle, 36, ref text, 4);
                }
            }
            catch { }
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (busy && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; return; }   // never leave half a panel behind
            base.OnFormClosing(e);
        }

        /* ------------------------------------------------------------ building blocks */

        void Reset()
        {
            body.SuspendLayout(); foot.SuspendLayout();
            Clear(body); Clear(foot);
            status = null; bar = null; primary = null; cancel = null; helpersBox = null;
            AcceptButton = null; CancelButton = null;
        }

        static void Clear(Control c)
        {
            var old = new List<Control>();
            foreach (Control k in c.Controls) old.Add(k);
            c.Controls.Clear();
            foreach (Control k in old) k.Dispose();
        }

        void Done()
        {
            body.ResumeLayout(); foot.ResumeLayout();
            if (primary != null && primary.Enabled) primary.Focus();
        }

        static Label Lbl(string text, Font font, Color color, int maxWidth, Color back)
        {
            var l = new Label();
            l.UseMnemonic = false;
            l.Font = font;
            l.ForeColor = color;
            l.BackColor = back;
            if (maxWidth > 0) l.MaximumSize = new Size(maxWidth, 0);
            l.AutoSize = true;
            l.Text = text;
            l.Size = l.GetPreferredSize(Size.Empty);   // now, not on the next layout: callers stack labels by their height
            return l;
        }

        int ContentWidth { get { return Theme.S(W - PAD * 2); } }

        /// <summary>Logo, title and one line under it. Returns the y below.</summary>
        int Header(string title, string sub)
        {
            int x = Theme.S(PAD), y = Theme.S(26), logo = Theme.S(56);
            body.Controls.Add(new Logo(logo) { Location = new Point(x, y) });
            int tx = x + logo + Theme.S(16), tw = ContentWidth - logo - Theme.S(16);
            Label t = Lbl(title, Theme.Title, Theme.Text, tw, Theme.Window);
            Label s = Lbl(sub, Theme.Body, Theme.Text2, tw, Theme.Window);
            int textH = t.Height + Theme.S(2) + s.Height;
            int ty = y + Math.Max(0, (logo - textH) / 2);
            t.Location = new Point(tx - Theme.S(1), ty);
            s.Location = new Point(tx, ty + t.Height + Theme.S(2));
            body.Controls.Add(t); body.Controls.Add(s);
            return Math.Max(y + logo, s.Bottom) + Theme.S(22);
        }

        int Paragraph(string text, int y, Color color)
        {
            Label l = Lbl(text, Theme.Body, color, ContentWidth, Theme.Window);
            l.Location = new Point(Theme.S(PAD), y);
            body.Controls.Add(l);
            return l.Bottom;
        }

        /// <summary>A card of label / value rows.</summary>
        int FactCard(List<string[]> rows, int y)
        {
            int pad = Theme.S(14), labelW = Theme.S(118), gap = Theme.S(9);
            var card = new Card(Theme.Panel, Theme.Line, Theme.S(10), Theme.Window);
            card.Location = new Point(Theme.S(PAD), y);
            card.Width = ContentWidth;
            int cy = pad;
            foreach (string[] r in rows)
            {
                Label k = Lbl(r[0], Theme.Body, Theme.Text2, labelW, Theme.Panel);
                Label v = Lbl(r[1], r.Length > 2 && r[2] == "strong" ? Theme.Strong : Theme.Body, Theme.Text, card.Width - pad * 2 - labelW, Theme.Panel);
                k.Location = new Point(pad, cy);
                v.Location = new Point(pad + labelW, cy);
                card.Controls.Add(k); card.Controls.Add(v);
                cy += Math.Max(k.Height, v.Height) + gap;
            }
            card.Height = cy - gap + pad;
            body.Controls.Add(card);
            return card.Bottom;
        }

        /// <summary>A notice: an icon in a status colour, then words (never colour alone).</summary>
        int Notice(string glyph, Color color, string text, int y)
        {
            int pad = Theme.S(12);
            var card = new Card(Theme.Panel, Theme.Contrast ? Theme.Border : Theme.Blend(Theme.Panel, color, 0.45), Theme.S(8), Theme.Window);
            card.Location = new Point(Theme.S(PAD), y);
            card.Width = ContentWidth;
            var icon = new Glyph(glyph, color);
            Label l = Lbl(text, Theme.Body, Theme.Text, card.Width - pad * 2 - icon.Width - Theme.S(10), Theme.Panel);
            card.Height = Math.Max(icon.Height, l.Height) + pad * 2 - Theme.S(2);
            icon.Location = new Point(pad, pad - Theme.S(1));
            l.Location = new Point(pad + icon.Width + Theme.S(10), pad - Theme.S(1));
            card.Controls.Add(icon); card.Controls.Add(l);
            card.AccessibleName = text;
            body.Controls.Add(card);
            return card.Bottom;
        }

        /// <summary>Footer: an optional ghost button on the left; the main action, then Cancel, on the right (Windows order).</summary>
        void Footer(string main, EventHandler onMain, string second, EventHandler onSecond, string left, EventHandler onLeft)
        {
            int r = Theme.S(W) - Theme.S(20), y = (Theme.S(FOOT) - Theme.S(30)) / 2;
            var buttons = new List<EgButton>();
            if (main != null) { primary = new EgButton(main, EgButton.Kinds.Accent); primary.Click += onMain; buttons.Add(primary); }
            if (second != null) { cancel = new EgButton(second, EgButton.Kinds.Push); cancel.Click += onSecond; buttons.Add(cancel); }
            for (int i = buttons.Count - 1; i >= 0; i--)
            {
                r -= buttons[i].Width;
                buttons[i].Location = new Point(r, y);
                r -= Theme.S(8);
            }
            foreach (EgButton b in buttons) foot.Controls.Add(b);
            if (left != null)
            {
                var g = new EgButton(left, EgButton.Kinds.Ghost);
                g.Location = new Point(Theme.S(14), y);
                g.Click += onLeft;
                foot.Controls.Add(g);
            }
            AcceptButton = primary;
            CancelButton = cancel ?? primary;
        }

        void ShowBusy(string words, string doing)
        {
            busy = true;
            if (primary != null)
            {
                // the main button says what is happening, keeping its right edge
                int right = primary.Right;
                primary.SetText(doing);
                primary.Left = right - primary.Width;
            }
            foreach (Control c in foot.Controls) c.Enabled = false;
            foreach (Control c in body.Controls) if (c is CheckBox) c.Enabled = false;
            // the left of the footer turns into progress: words above a thin bar
            var leftOver = new List<Control>();
            foreach (Control c in foot.Controls) if (c is EgButton && ((EgButton)c).Kind == EgButton.Kinds.Ghost) leftOver.Add(c);
            foreach (Control c in leftOver) { foot.Controls.Remove(c); c.Dispose(); }
            int x = Theme.S(PAD), w = (primary != null ? primary.Left : Theme.S(W - 200)) - x - Theme.S(24);
            status = Lbl(words, Theme.Body, Theme.Text2, w, Theme.Panel);
            status.AutoSize = false;
            status.Size = new Size(w, Theme.S(20));
            status.AutoEllipsis = true;
            status.Location = new Point(x, Theme.S(14));
            bar = new EgProgress();
            bar.Location = new Point(x, Theme.S(40));
            bar.Width = w;
            foot.Controls.Add(status); foot.Controls.Add(bar);
            Cursor = Cursors.AppStarting;
        }

        internal void SetProgress(double f, string words)
        {
            if (bar != null) bar.Value = f;
            if (status != null) status.Text = words;
        }

        void Work(Action<Engine> job, Action after)
        {
            var engine = new Engine(paths);
            engine.Progress = delegate (double f, string w)
            {
                if (IsHandleCreated) BeginInvoke((Action)delegate { SetProgress(f, w); });
            };
            var t = new Thread(delegate ()
            {
                Exception err = null;
                try { job(engine); }
                catch (Exception e) { err = e; Engine.Log("Failed: " + e); }
                BeginInvoke((Action)delegate
                {
                    busy = false;
                    Cursor = Cursors.Default;
                    if (err != null) ShowError(err); else after();
                });
            });
            t.IsBackground = true;
            t.Start();
        }

        static string Pretty(string path)
        {
            string roaming = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            if (path.StartsWith(roaming, StringComparison.OrdinalIgnoreCase)) return "%APPDATA%" + path.Substring(roaming.Length);
            return path;
        }

        /* ------------------------------------------------------------ install */

        string lastError;

        internal void ShowWelcome()
        {
            Reset();
            Text = Product.Name + " Setup";
            Facts f = Facts;
            int y = Header(Product.Name, "Version " + Product.Version + " for Adobe Premiere Pro 2022 and later");
            y = Paragraph("Editing tools inside Premiere Pro: cut silences and filler words, add captions, zooms, B-roll and music, and run it all at once with Auto edit.", y, Theme.Text) + Theme.S(16);

            var rows = new List<string[]>();
            if (f.Installed != null)
                rows.Add(new[] { "Installed", f.Linked ? "Linked to a project folder (development)" : "Version " + f.Installed });
            rows.Add(new[] { "Premiere Pro", f.PremierePath != null ? f.PremiereName + (f.PremiereRunning ? " (open now)" : "") : "Not found. The panel will be ready once you install it." });
            rows.Add(new[] { "For", Environment.UserName + " only. No administrator rights needed." });
            rows.Add(new[] { "Folder", Pretty(paths.Extensions) });
            y = FactCard(rows, y) + Theme.S(14);

            if (lastError != null)
                y = Notice("error", Theme.Bad, lastError, y) + Theme.S(10);
            else
                y = Paragraph("Setup also lets Premiere Pro load panels that aren't signed by Adobe (PlayerDebugMode). This panel needs it.", y, Theme.Text2);

            string main = "Install";
            int cmp = Engine.CompareVersions(Product.Version, f.Installed);
            if (f.Installed != null && !f.Linked)
                main = cmp > 0 ? "Update" : cmp < 0 ? "Install version " + Product.Version : "Reinstall";
            if (lastError != null) main = "Try again";
            Footer(main, delegate { Install(); }, "Cancel", delegate { Close(); },
                f.Installed != null && !f.Linked ? "Uninstall" : null, delegate { o.Uninstall = true; ShowUninstall(); });
            Done();
        }

        void Install()
        {
            lastError = null;
            ShowBusy("Starting…", "Installing…");
            Work(delegate (Engine e) { e.Install(); }, delegate
            {
                Facts.Installed = Product.Version;
                Facts.Linked = false;
                Facts.PremiereRunning = Checks.PremiereRunning();
                ShowInstalled();
                CheckHelpers();
            });
        }

        void ShowError(Exception e)
        {
            string what = e is UnauthorizedAccessException || e is IOException
                ? "Setup couldn't replace the panel's files. Close Premiere Pro and try again."
                : "Setup couldn't finish.";
            lastError = what + " (" + e.Message.TrimEnd('.') + ".)";
            ExitCode = 1;
            if (o.Uninstall) ShowUninstall(); else ShowWelcome();
        }

        internal void ShowInstalled()
        {
            Reset();
            ExitCode = 0;
            Facts f = Facts;
            int y = Header(Product.Name + " is installed", "Version " + Product.Version);
            y = Paragraph("Open Premiere Pro, then choose Window > Extensions > " + Product.Name + ".", y, Theme.Text) + Theme.S(14);
            if (f.PremiereRunning)
                y = Notice("warning", Theme.Warn, "Premiere Pro is open. Close it and start it again to load the panel.", y) + Theme.S(14);
            else y += Theme.S(4);

            Label h = Lbl("Optional helpers", Theme.Strong, Theme.Text, ContentWidth, Theme.Window);
            h.Location = new Point(Theme.S(PAD), y);
            body.Controls.Add(h);
            Label hs = Lbl("Some tools use these. Everything else works without them.", Theme.Body, Theme.Text2, ContentWidth, Theme.Window);
            hs.Location = new Point(Theme.S(PAD), h.Bottom + Theme.S(2));
            body.Controls.Add(hs);
            y = hs.Bottom + Theme.S(12);

            helpersBox = new Panel { BackColor = Theme.Window, Location = new Point(Theme.S(PAD), y), Size = new Size(ContentWidth, Theme.S(H - FOOT) - y - Theme.S(8)) };
            body.Controls.Add(helpersBox);
            FillHelpers();

            bool canOpen = f.PremierePath != null && !f.PremiereRunning;
            if (canOpen) Footer("Open Premiere Pro", delegate { OpenPremiere(); }, "Close", delegate { Close(); }, null, null);
            else Footer("Close", delegate { Close(); }, null, null, null, null);
            Done();
        }

        void OpenPremiere()
        {
            try { Process.Start(new ProcessStartInfo(Facts.PremierePath) { UseShellExecute = true }); Close(); }
            catch (Exception e) { Engine.Log("Could not open Premiere Pro: " + e.Message); }
        }

        void CheckHelpers()
        {
            var t = new Thread(delegate ()
            {
                List<Helper> list;
                try { list = Checks.Helpers(); } catch (Exception e) { Engine.Log("Helper check failed: " + e.Message); list = new List<Helper>(); }
                if (IsHandleCreated) BeginInvoke((Action)delegate { Facts.Helpers = list; FillHelpers(); });
            });
            t.IsBackground = true;
            t.Start();
        }

        internal void FillHelpers()
        {
            if (helpersBox == null) return;
            Clear(helpersBox);
            if (Facts.Helpers == null)
            {
                Label wait = Lbl("Checking this computer…", Theme.Body, Theme.Text2, helpersBox.Width, Theme.Window);
                helpersBox.Controls.Add(wait);
                return;
            }
            int y = 0;
            foreach (Helper hp in Facts.Helpers)
            {
                var icon = new Glyph(hp.Ready ? "check" : "info", hp.Ready ? Theme.Good : Theme.Text2);
                icon.Location = new Point(0, y + Theme.S(1));
                helpersBox.Controls.Add(icon);
                int x = icon.Width + Theme.S(10);
                EgButton copy = null;
                if (hp.Command != null)
                {
                    copy = new EgButton("Copy command", EgButton.Kinds.Push);
                    copy.AccessibleName = "Copy the command: " + hp.Command;
                    string cmd = hp.Command;
                    EgButton self = copy;
                    copy.Click += delegate
                    {
                        try { Clipboard.SetText(cmd); self.Text = "Copied"; } catch { self.Text = "Couldn't copy"; }
                        var timer = new System.Windows.Forms.Timer { Interval = 2000 };
                        timer.Tick += delegate { timer.Stop(); timer.Dispose(); if (!self.IsDisposed) self.Text = "Copy command"; };
                        timer.Start();
                    };
                }
                int textW = helpersBox.Width - x - (copy != null ? copy.Width + Theme.S(12) : 0);
                Label name = Lbl(hp.Name, Theme.Strong, Theme.Text, textW, Theme.Window);
                name.Location = new Point(x, y);
                Label use = Lbl(hp.Use, Theme.Body, Theme.Text2, textW - name.Width - Theme.S(8), Theme.Window);
                use.AutoSize = false; use.AutoEllipsis = true;
                use.Size = new Size(Math.Max(0, textW - name.Width - Theme.S(8)), name.Height);
                use.Location = new Point(name.Right + Theme.S(8), y);
                helpersBox.Controls.Add(name); helpersBox.Controls.Add(use);
                int y2 = name.Bottom + Theme.S(2);
                Label detail = Lbl(hp.Detail, Theme.Body, hp.Ready ? Theme.Text2 : Theme.Text, textW, Theme.Window);
                detail.Location = new Point(x, y2);
                helpersBox.Controls.Add(detail);
                int bottom = detail.Bottom;
                if (hp.Command != null)
                {
                    Label cmd = Lbl(hp.Command, Theme.Mono, Theme.Text, textW, Theme.Window);
                    cmd.Location = new Point(x, detail.Bottom + Theme.S(3));
                    helpersBox.Controls.Add(cmd);
                    bottom = cmd.Bottom;
                    copy.Location = new Point(helpersBox.Width - copy.Width, y + (bottom - y - copy.Height) / 2);
                    helpersBox.Controls.Add(copy);
                }
                y = bottom + Theme.S(14);
            }
        }

        /* ------------------------------------------------------------ uninstall */

        bool removed, dataKept;

        internal void ShowUninstall()
        {
            Reset();
            Text = "Uninstall " + Product.Name;
            Facts f = Facts;
            if (f.Installed == null && !removed)
            {
                Header(Product.Name + " isn't installed", "There is nothing to remove.");
                Footer("Close", delegate { Close(); }, null, null, null, null);
                Done();
                return;
            }
            int y = Header("Remove " + Product.Name, "Version " + (f.Installed ?? Product.Version));
            y = Paragraph("This removes the panel from Premiere Pro. Your settings, presets and saved transcripts are kept unless you tick the box, so a later install starts where you left off.", y, Theme.Text) + Theme.S(16);
            var data = new EgCheck("Also delete my settings, presets, keys and saved transcripts");
            data.Location = new Point(Theme.S(PAD) - Theme.S(3), y);
            data.Checked = o.RemoveData;
            data.CheckedChanged += delegate { o.RemoveData = data.Checked; };
            body.Controls.Add(data);
            y = data.Bottom + Theme.S(14);
            if (lastError != null)
                y = Notice("error", Theme.Bad, lastError, y) + Theme.S(10);
            else
                y = Paragraph("Premiere Pro keeps loading unsigned panels (PlayerDebugMode stays on), because other panels may need it.", y, Theme.Text2);
            Footer(lastError != null ? "Try again" : "Remove", delegate { Uninstall(); }, "Cancel", delegate { Close(); }, null, null);
            Done();
        }

        void Uninstall()
        {
            lastError = null;
            bool wipe = o.RemoveData;
            ShowBusy("Starting…", "Removing…");
            Work(delegate (Engine e) { e.Uninstall(wipe); }, delegate
            {
                removed = true;
                dataKept = !wipe && Directory.Exists(paths.Data);
                Facts.Installed = null;
                Facts.PremiereRunning = Checks.PremiereRunning();
                ShowRemoved();
            });
        }

        internal void ShowRemoved()
        {
            Reset();
            ExitCode = 0;
            int y = Header(Product.Name + " was removed", "Thanks for using it.");
            if (dataKept)
                y = Paragraph("Your settings are kept in " + Pretty(paths.Data) + ". Delete that folder to remove them too.", y, Theme.Text) + Theme.S(14);
            if (Facts.PremiereRunning)
                y = Notice("warning", Theme.Warn, "Premiere Pro is open. Restart it to finish.", y);
            Footer("Close", delegate { Close(); }, null, null, null, null);
            Done();
        }

#if SNAPSHOT
        internal void ForceDataKept(bool kept) { removed = true; dataKept = kept; }
        internal void ForceError(string text) { lastError = text; }
        internal void ForceBusy(double f, string words) { ShowBusy(words, "Installing…"); SetProgress(f, words); busy = false; }
#endif
    }

#if SNAPSHOT
    /// <summary>Pictures of every page, for checking the design without clicking through setup.</summary>
    static class Shots
    {
        public static int Run(Options o, Paths p)
        {
            Directory.CreateDirectory(o.Snapshot);
            string tag = (o.Theme ?? "auto") + "-" + Math.Round(Theme.Scale * 100);
            var fresh = new Facts { PremierePath = @"C:\Program Files\Adobe\Adobe Premiere Pro 2025\Adobe Premiere Pro.exe", PremiereName = "Premiere Pro 2025" };
            var installed = new Facts { Installed = "0.9.0", PremierePath = fresh.PremierePath, PremiereName = fresh.PremiereName, PremiereRunning = true };
            var helpers = new List<Helper> {
                new Helper { Name = "Whisper", Use = "Transcripts on this computer", Ready = true, Detail = "Ready" },
                new Helper { Name = "FFmpeg", Use = "B-roll selector and Music video", Detail = "Not found. Install it with:", Command = "winget install Gyan.FFmpeg" },
                new Helper { Name = "Media Encoder", Use = "Proxies and batch export", Detail = "Not found. Install it from the Creative Cloud app." } };

            Shoot(o.Snapshot, o, p, fresh, "1-welcome-" + tag, delegate (MainForm f) { f.ShowWelcome(); });
            Shoot(o.Snapshot, o, p, installed, "2-update-" + tag, delegate (MainForm f) { f.ShowWelcome(); });
            Shoot(o.Snapshot, o, p, fresh, "3-installing-" + tag, delegate (MainForm f) { f.ShowWelcome(); f.ForceBusy(0.62, "Copying files (142 of 230)…"); });
            Shoot(o.Snapshot, o, p, installed, "4-error-" + tag, delegate (MainForm f) { f.ForceError("Setup couldn't replace the panel's files. Close Premiere Pro and try again. (Access to the path is denied.)"); f.ShowWelcome(); });
            var done = new Facts { Installed = "1.0.0", PremierePath = fresh.PremierePath, PremiereName = fresh.PremiereName, PremiereRunning = true, Helpers = helpers };
            Shoot(o.Snapshot, o, p, done, "5-installed-" + tag, delegate (MainForm f) { f.ShowInstalled(); });
            var checking = new Facts { Installed = "1.0.0", PremierePath = fresh.PremierePath, PremiereName = fresh.PremiereName };
            Shoot(o.Snapshot, o, p, checking, "6-checking-" + tag, delegate (MainForm f) { f.ShowInstalled(); });
            var un = new Options { Uninstall = true };
            Shoot(o.Snapshot, un, p, new Facts { Installed = "1.0.0" }, "7-uninstall-" + tag, delegate (MainForm f) { f.ShowUninstall(); });
            Shoot(o.Snapshot, un, p, new Facts { PremiereRunning = true }, "8-removed-" + tag, delegate (MainForm f) { f.ForceDataKept(true); f.ShowRemoved(); });
            return 0;
        }

        static void Dump(Control c, string indent, System.Text.StringBuilder sb)
        {
            sb.AppendLine(indent + c.GetType().Name + " " + c.Bounds + " \"" + (c.Text.Length > 30 ? c.Text.Substring(0, 30) : c.Text) + "\" font=" + c.Font.Name + " " + c.Font.Size);
            foreach (Control k in c.Controls) Dump(k, indent + "  ", sb);
        }

        static void Shoot(string dir, Options o, Paths p, Facts facts, string name, Action<MainForm> setup)
        {
            using (var f = new MainForm(o, p, facts))
            {
                f.StartPosition = FormStartPosition.Manual;
                f.Location = new Point(-20000, -20000);
                f.ShowInTaskbar = false;
                f.Show();
                setup(f);
                Application.DoEvents();
                var dump = new System.Text.StringBuilder();
                Dump(f, "", dump);
                File.WriteAllText(Path.Combine(dir, name + ".txt"), dump.ToString());
                using (var bmp = new Bitmap(f.ClientSize.Width, f.ClientSize.Height))
                {
                    var host = f.Controls;
                    // client area only: draw each top-level child where it sits
                    using (Graphics g = Graphics.FromImage(bmp)) g.Clear(Theme.Window);
                    foreach (Control c in host)
                    {
                        using (var part = new Bitmap(Math.Max(1, c.Width), Math.Max(1, c.Height)))
                        {
                            c.DrawToBitmap(part, new Rectangle(0, 0, c.Width, c.Height));
                            using (Graphics g = Graphics.FromImage(bmp)) g.DrawImage(part, c.Left, c.Top);
                        }
                    }
                    bmp.Save(Path.Combine(dir, name + ".png"), System.Drawing.Imaging.ImageFormat.Png);
                }
                f.Close();
            }
        }
    }
#endif
}
