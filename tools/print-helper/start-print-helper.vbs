Set sh = CreateObject("WScript.Shell")
sh.Environment("Process")("PAVA_ALLOWED_ORIGINS") = "https://pava.mizzenmast.dev"
sh.CurrentDirectory = "C:\pava-hardware\tools\print-helper"
sh.Run "node pava-print-helper.mjs", 0, False