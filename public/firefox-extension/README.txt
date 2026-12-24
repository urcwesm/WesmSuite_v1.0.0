URC-WESM Firefox MPI Bridge (Mouse-Proof Upload Helper)
=======================================================

One-time setup in Mozilla Firefox:
1. Unzip this folder to a permanent location (e.g. Documents\URC-WESM-Firefox-Bridge).
2. Open Firefox and go to:  about:debugging#/runtime/this-firefox
3. Click "Load Temporary Add-on..." and select manifest.json inside this folder.
4. Open your MPI URL, log in, and keep the "Working - MPI -" popup window open.
5. (If the Upload Bid button is icon-only) Click the extension icon in Firefox toolbar,
   click "Pick Upload Bid Icon (1-Click)", and click that icon once. Done forever!

How it works:
- No mouse movement or focus stealing — safe to click anywhere while uploading.
- Switches to the Bid/Offer tab if needed, clicks the Upload Bid icon, attaches the XML
  directly to the page's file input (or Upload & Submit popup), and stops safely before Submit.
- Note: Firefox clears Temporary Add-ons when closed unless loaded again (or installed
  permanently using Firefox Developer Edition / ESR with unsigned extensions enabled).
