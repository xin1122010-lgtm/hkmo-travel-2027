# 旅遊日誌 V4

網站：https://xin1122010-lgtm.github.io/hkmo-travel-2027/

V4 保留 V3 的行程、美食、住宿交通、分帳、清單、筆記、JSON 備份及 PWA 功能。新使用者首次開啟時不會建立範例旅行；每趟旅行都會建立獨立邀請網址，旅伴可共同編輯同步。

既有 V3 使用者第一次在原裝置開啟新版時，網站會讀取 `travel-v2` 本機資料並上傳至 Supabase。請勿先清除瀏覽器網站資料；其他裝置需透過旅程邀請連結加入。

## Supabase

專案 `travel-journal` 使用 `supabase/migrations` 的 SQL 遷移檔。旅行資料表啟用 RLS，前端不具備資料表直接讀寫權；前端只可呼叫公開 RPC，RPC 驗證每趟旅行的 owner 或 invite 隨機權杖。Owner token 不會回傳給邀請者。

前端使用 Supabase publishable key，沒有使用 service-role key。

## 旅程天氣

旅程頁上方顯示目前天氣、體感溫度及三天預報。可選擇城市或搜尋其他城市，城市設定會隨旅程同步。使用定位需由裝置授權，約略座標僅用於向 Open-Meteo 查詢，不寫入旅程。天氣需要網路，資料由 [Open-Meteo](https://open-meteo.com/) 提供。預報依查詢當日開始，無法預測遠期旅遊日期的天氣。

## 照片與心得

筆記頁保留原有文字筆記，並提供景點、美食照片紀錄及旅程心得。每則最多五張照片，可編輯文字、留言及刪除紀錄。旅伴使用同一旅程邀請連結即可查看與共同編輯。照片會在裝置端壓縮成 JPEG，儲存在私人 Supabase Storage bucket。Edge Function 以旅程權杖驗證存取，透過限時網址顯示照片。照片與留言需連線查看，現有 JSON 備份不含照片紀錄、心得及留言。

資料庫遷移位於 `supabase/migrations`，函式原始碼位於 `supabase/functions/travel-memories`。部署時需先套用遷移，再部署函式。函式自行驗證旅程權杖，因此關閉平台 JWT 驗證。


## 旅程照片牆

筆記頁上方直接顯示這趟旅程的照片。選取照片時可先預覽、移除個別照片，再儲存紀錄。照片牆可放大或刪除單張照片，刪除照片會保留原紀錄、心得與留言。刪除後旅伴同步看到變更。
