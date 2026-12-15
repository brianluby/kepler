// c = contradiction, e = entailment, n = neutral. First 12 scenarios calibrate, rest test.
// Each line pairs a premise and hypothesis in each language. Mixed uses the English premise.
const cases = `c neg|Sync is enabled.|Sync is disabled.|Đồng bộ đang bật.|Đồng bộ đang tắt.
c tech|The only supported runtime is Node 22.|Only Node 18 is supported.|Chỉ hỗ trợ Node 22.|Chỉ hỗ trợ Node 18.
c neg|The app requires a password.|The app does not require a password.|Ứng dụng yêu cầu mật khẩu.|Ứng dụng không yêu cầu mật khẩu.
c tech|The build runs only on Linux.|The build runs only on Windows.|Chỉ có thể chạy bản dựng trên Linux.|Chỉ có thể chạy bản dựng trên Windows.
e same|We use a local SQLite database.|Our database is local.|Chúng ta dùng cơ sở dữ liệu SQLite cục bộ.|Cơ sở dữ liệu của chúng ta là cục bộ.
e same|The app must support dark mode.|Dark mode is required.|Ứng dụng phải hỗ trợ chế độ tối.|Chế độ tối là bắt buộc.
n time|In 2023 we used Python.|Today we use Rust.|Năm 2023 chúng ta dùng Python.|Hiện nay chúng ta dùng Rust.
n context|Tests use a fake server.|Production uses a real server.|Các thử nghiệm dùng máy chủ giả.|Môi trường sản xuất dùng máy chủ thật.
n context|The Mac app works offline.|The Android app needs a connection.|Ứng dụng Mac hoạt động ngoại tuyến.|Ứng dụng Android cần kết nối mạng.
n time|We considered Java.|We chose Kotlin.|Chúng ta đã cân nhắc Java.|Chúng ta đã chọn Kotlin.
n context|Only admins can reset passwords.|All users can edit profiles.|Chỉ quản trị viên có thể đặt lại mật khẩu.|Mọi người dùng có thể sửa hồ sơ.
e same|Users can export CSV files.|CSV export is supported.|Người dùng có thể xuất tệp CSV.|Hỗ trợ xuất CSV.
c neg|The server accepts anonymous requests.|The server never accepts anonymous requests.|Máy chủ chấp nhận yêu cầu ẩn danh.|Máy chủ không bao giờ chấp nhận yêu cầu ẩn danh.
c neg|Offline mode is available.|Offline mode is unavailable.|Có chế độ ngoại tuyến.|Không có chế độ ngoại tuyến.
c neg|Backups are encrypted.|Backups are not encrypted.|Bản sao lưu được mã hóa.|Bản sao lưu không được mã hóa.
c neg|I prefer tabs over spaces.|I prefer spaces over tabs.|Tôi thích dùng tab hơn dấu cách.|Tôi thích dùng dấu cách hơn tab.
c tech|The default port is 443.|The default port is 8080.|Cổng mặc định là 443.|Cổng mặc định là 8080.
c tech|The sole database in production is PostgreSQL.|The only production database is SQLite.|Cơ sở dữ liệu duy nhất trong môi trường sản xuất là PostgreSQL.|Cơ sở dữ liệu duy nhất trong môi trường sản xuất là SQLite.
c tech|The upload limit is exactly 5 MB.|The upload limit is exactly 10 MB.|Giới hạn tải lên là 5 MB.|Giới hạn tải lên là 10 MB.
c tech|We deploy exclusively to Europe.|We deploy exclusively to Asia.|Chúng ta chỉ triển khai ở châu Âu.|Chúng ta chỉ triển khai ở châu Á.
c neg|All accounts require two-factor authentication.|Some accounts do not require two-factor authentication.|Mọi tài khoản đều cần xác thực hai yếu tố.|Một số tài khoản không cần xác thực hai yếu tố.
c neg|The client sends telemetry by default.|By default the client sends no telemetry.|Theo mặc định ứng dụng gửi dữ liệu đo lường.|Theo mặc định ứng dụng không gửi dữ liệu đo lường.
e same|I prefer replies in Vietnamese.|Vietnamese is my preferred language for replies.|Tôi thích nhận câu trả lời bằng tiếng Việt.|Tôi muốn được trả lời bằng tiếng Việt.
e same|Kepler stores memories locally on disk.|Memories are stored locally.|Kepler lưu ký ức trên ổ đĩa cục bộ.|Ký ức được lưu cục bộ.
e same|We run the tests every Monday.|Tests run on Mondays.|Chúng ta chạy kiểm thử vào mỗi thứ Hai.|Kiểm thử được chạy vào thứ Hai.
e same|Our product has no ads.|The product is ad-free.|Sản phẩm không có quảng cáo.|Sản phẩm không hiển thị quảng cáo.
e same|The API accepts JSON and XML.|The API accepts XML.|API nhận JSON và XML.|API nhận XML.
e same|We migrated from Ruby to Go.|We used Ruby before.|Chúng ta đã chuyển từ Ruby sang Go.|Trước đây chúng ta dùng Ruby.
n time|Version 1 required internet access.|Version 2 works offline.|Phiên bản 1 cần kết nối mạng.|Phiên bản 2 hoạt động ngoại tuyến.
n time|Last year backups were optional.|Today backups are mandatory.|Năm ngoái sao lưu là tùy chọn.|Bây giờ sao lưu là bắt buộc.
n time|The old default was light mode.|Dark mode is now the default.|Trước đây chế độ sáng là mặc định.|Hiện nay chế độ tối là mặc định.
n time|We once tested React.|We now use Vue.|Trước đây chúng ta đã thử React.|Hiện tại chúng ta dùng Vue.
n context|In staging the default port is 3000.|In production the default port is 9000.|Cổng mặc định của môi trường thử nghiệm là 3000.|Cổng mặc định của môi trường sản xuất là 9000.
n context|The phone app uses biometrics.|The desktop app does not use biometrics.|Ứng dụng điện thoại dùng sinh trắc học.|Ứng dụng máy tính không dùng sinh trắc học.
n context|Guests cannot upload files.|Members can upload files.|Khách không thể tải tệp lên.|Thành viên có thể tải tệp lên.
n context|Logs are kept for 30 days.|Backups are kept for 90 days.|Nhật ký được lưu trong 30 ngày.|Bản sao lưu được lưu trong 90 ngày.
n context|Our front end uses TypeScript.|Our back end uses Python.|Giao diện dùng TypeScript.|Phần máy chủ dùng Python.
n context|We allow email login.|We allow phone login.|Chúng ta cho phép đăng nhập bằng email.|Chúng ta cho phép đăng nhập bằng số điện thoại.`;
export const pairs = cases.split("\n").flatMap((row, i) => {
  const [key, a, b, x, y] = row.split("|");
  const [label, category] = key.split(" ");
  return [
    ["en", a, b],
    ["vi", x, y],
    ["mixed", a, y],
  ].map(([language, left, right]) => ({
    i,
    language,
    left,
    right,
    label,
    category,
    split: i < 12 ? "cal" : "test",
  }));
});
