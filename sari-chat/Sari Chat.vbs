' Sari Chat: bật server (cổng 8790, chỉ trong máy) nếu chưa chạy, rồi mở CỬA SỔ ỨNG DỤNG riêng (Edge --app).
' Có tham số bất kỳ (vd "nobrowser") = chỉ bật server, không mở cửa sổ (dùng cho Startup).
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
here = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = here
node = "node"
If fso.FileExists(here & "\node-path.txt") Then node = """" & Trim(Replace(Replace(fso.OpenTextFile(here & "\node-path.txt").ReadAll, vbCr, ""), vbLf, "")) & """"
Set ex = sh.Exec("cmd /c netstat -ano | findstr 127.0.0.1:8790 | findstr LISTENING")
If ex.StdOut.ReadAll() = "" Then
  sh.Run "cmd /c """ & node & " server.mjs >> sari-chat.log 2>&1""", 0, False
  WScript.Sleep 2500
End If
If WScript.Arguments.Count = 0 Then
  edge = sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Microsoft\Edge\Application\msedge.exe"
  If Not fso.FileExists(edge) Then edge = sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Microsoft\Edge\Application\msedge.exe"
  prof = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\SariChatWindow"
  If fso.FileExists(edge) Then
    sh.Run """" & edge & """ --app=http://127.0.0.1:8790/ --user-data-dir=""" & prof & """ --window-size=980,820 --no-first-run", 1, False
  Else
    sh.Run "http://127.0.0.1:8790/"
  End If
End If
