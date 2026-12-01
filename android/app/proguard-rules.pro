# Keep the JS bridge methods (called from WebView JavaScript).
-keepclassmembers class art.alfikr.attendance.MainActivity$Bridge {
   @android.webkit.JavascriptInterface <methods>;
}
