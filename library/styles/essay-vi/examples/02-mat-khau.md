# Mẫu: Mật khẩu không nằm trong ngăn kéo

## Brief

- Thể loại: bài luận giải thích công nghệ; khán giả: người dùng mạng không cần nền tảng lập trình.
- Độ dài mục tiêu: khoảng bốn phút, 750–850 tiếng nói.
- Câu hỏi trung tâm: vì sao một trang web tử tế không thể cho bạn biết mật khẩu cũ?
- Lời hứa: hiểu cách kiểm tra mật khẩu mà không cần giữ lại chính mật khẩu, cùng những giới hạn của cách làm ấy.
- Ẩn dụ chính: dấu vân tay của mật khẩu; một dấu kỹ thuật, không phải dấu vân tay sinh trắc và không bảo đảm mỗi mật khẩu có dấu riêng.

## Kế hoạch mạch (throughline)

- **Không giữ mật khẩu vẫn có thể kiểm tra mật khẩu.** Đặt cảnh quên mật khẩu và nêu nghịch lý; người xem mang theo sự khác nhau giữa lưu và kiểm tra.
- **Một dấu vân tay nhanh vẫn để lộ đường đoán.** Giới thiệu băm rồi thử giới hạn của nó; người xem biết kẻ tấn công có thể thử từ điển.
- **Muối làm các phép đoán không dùng chung được.** Nối lỗ hổng với muối; người xem hiểu giá trị riêng cho từng bản ghi, không nhầm với bí mật.
- **Làm phép thử tốn sức mua thêm thời gian.** Bổ sung phép băm mật khẩu chậm và kết lại với yêu cầu đặt lại; người xem biết bảo vệ không phải bất khả xâm phạm.

## Lời dẫn

### Không giữ mật khẩu vẫn có thể kiểm tra mật khẩu.

Mình nhìn màn hình đăng nhập của một cửa hàng trực tuyến. Ô mật khẩu hiện một hàng chấm đen; mình gõ sai, rồi bấm vào dòng quên mật khẩu. Một tin nhắn dẫn đến trang đặt mật khẩu mới. Mình hơi bực: trang nhận ra mật khẩu khi mình gõ đúng, vậy sao không gửi lại mật khẩu cũ?

Khoan đã. Nhận ra một thứ không nhất thiết là giữ bản gốc của nó. Một trang được thiết kế cẩn thận có thể kiểm tra câu bạn nhập mà không lưu mật khẩu dưới dạng đọc lại được. Phần thú vị nằm ở chỗ phép kiểm tra ấy được xây ra sao, và vì sao chỉ che chữ đi vẫn chưa đủ để bảo vệ bạn.

Hãy hình dung hệ thống tạo một dấu vân tay kỹ thuật từ mật khẩu khi bạn đăng ký, rồi lưu dấu đó thay vì lưu nguyên văn. Khi bạn đăng nhập, nó tạo lại dấu từ câu vừa nhập và so với dấu đã lưu. Nếu khớp, hệ thống có cơ sở để chấp nhận; nếu không, nó từ chối. Người giữ cơ sở dữ liệu không cần mở một ngăn kéo chứa mật khẩu gốc để làm việc này.

Phép tạo dấu ấy gọi là băm. Đi từ mật khẩu đến dấu thì máy tính làm được, nhưng từ dấu tìm ngược lại mật khẩu không có cách thực tế nói chung. Dấu này không phải vân tay thật, và hai mật khẩu khác nhau vẫn có thể trùng dấu.

Khó đảo ngược không có nghĩa là khó đoán.

Nếu người khác đoán thử mật khẩu rồi tự tính dấu thì chuyện gì xảy ra?

### Một dấu vân tay nhanh vẫn để lộ đường đoán.

Giả sử một kẻ lấy được bảng dấu. Hắn có thể lấy mật khẩu hay gặp, tính dấu rồi đem so. Dấu trùng cho hắn một ứng viên có thể thử đăng nhập. Mật khẩu dễ đoán làm con đường này ngắn hơn.

Lưu dấu băm vẫn tốt hơn để lộ nguyên mật khẩu khi bảng dữ liệu bị đọc. Nhưng nếu phép băm quá nhanh, máy có thể thử rất nhiều ứng viên. Kẻ tấn công còn có thể chuẩn bị sẵn bảng ứng viên và dấu tương ứng, rồi tra bảng khi lấy được dữ liệu.

Việc đoán có thể bắt đầu từ trước khi bảng bị lộ.

Giữ kín thuật toán không phải cách bảo vệ đáng tin: khi bảng bị lộ, kẻ tấn công có thể tự thử. Làm sao ngăn công sức chuẩn bị phục vụ hàng loạt tài khoản?

### Muối làm các phép đoán không dùng chung được.

Hệ thống thêm vào mỗi mật khẩu một giá trị ngẫu nhiên riêng trước khi tạo dấu. Giá trị ấy được gọi là muối. Muối được lưu cùng dấu để dùng lại lúc bạn đăng nhập; nó không cần là bí mật.

Muối thay đổi món gì?

Hai người chọn cùng mật khẩu nhưng có muối khác nhau thường có dấu khác nhau. Bảng chuẩn bị cho muối này không dùng trực tiếp cho muối khác: kẻ tấn công phải tính lại các ứng viên theo từng giá trị muối.

Hình dung hai tài khoản ở cùng một cửa hàng. Nếu không có muối, cùng một mật khẩu cho cùng một dấu; với muối riêng, kẻ đoán không thể lấy kết quả đã tính cho tài khoản này áp thẳng sang tài khoản kia.

Có dấu và muối rồi, kẻ tấn công vẫn tự thử được từng ứng viên ngoài hệ thống. Làm thế nào để mỗi lần thử ấy tốn công hơn?

### Làm phép thử tốn sức mua thêm thời gian.

Một hệ thống tốt dùng thuật toán băm chuyên cho mật khẩu, được thiết kế để tốn tài nguyên và điều chỉnh được chi phí. Bạn đăng nhập một lần thì phải chờ thêm một chút; kẻ thử cả núi ứng viên phải trả giá đó cho từng lần. Một số thuật toán còn đòi hỏi nhiều bộ nhớ, khiến thử song song tốn kém hơn.

Thời gian cũng là một lớp bảo vệ.

Năm hai nghìn không trăm mười lăm, nhóm của Alex Biryukov, Daniel Dinu và Dmitry Khovratovich giành chiến thắng trong cuộc thi băm mật khẩu với thuật toán Ác gôn hai. Mức chi phí cần vừa sức máy chủ: thấp quá thì việc đoán rẻ, cao quá thì bạn phải chờ lâu.

Mật khẩu yếu vẫn có thể bị đoán, và đường đặt lại mật khẩu cũng cần được bảo vệ. Nhưng giờ khi cửa hàng chỉ mời mình đặt mật khẩu mới, mình nhìn thông báo ấy khác đi. Chiếc ngăn kéo giữ dấu kiểm tra, chứ không cất mật khẩu cũ để lấy ra gửi cho mình.

## Chú giải kỹ thuật

| Đoạn/trích ngắn | Kỹ thuật | Vì sao hiệu quả |
|---|---|---|
| Màn hình đăng nhập cửa hàng | 1, 11 | Tình huống sử dụng quen thuộc mở ra vấn đề cụ thể. |
| “Nhận ra một thứ không nhất thiết là giữ bản gốc” | 2, 3 | Đảo trực giác và hứa giải thích cơ chế. |
| Các tiêu đề trong lời dẫn | 4 | Mỗi phần có kết luận thay vì tên chủ đề. |
| “Lưu dấu băm vẫn tốt hơn” | 5 | Công nhận ích lợi của băm trước khi chỉ ra điểm yếu. |
| “mỗi lần thử ấy tốn công hơn” | 6 | Mở câu hỏi về chi phí mà phần sau giải đáp. |
| Dấu vân tay kỹ thuật, không phải sinh trắc | 7 | Tạo hình ảnh kiểm tra và ngăn suy diễn sai. |
| Tên thuật toán đọc thành “Ác gôn hai” | 8 | Giữ tên kỹ thuật có thể đọc thành lời. |
| Nhóm Biryukov và cuộc thi năm 2015 | 12 | Neo ngắn vào sự kiện có nguồn kiểm chứng. |
| Chiếc ngăn kéo không chứa mật khẩu | 14 | Trở lại tình huống đầu với nghĩa mới. |

## Kiểm tra nội dung

- OWASP, [Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html): lưu mật khẩu bằng băm chuyên dụng có muối, không mã hóa thuận nghịch; khuyến nghị Argon2id và bàn về hệ số chi phí. Việc gửi lại mật khẩu cũ không thể thực hiện từ bản băm một chiều đúng nghĩa; khả năng đoán thành công không phải phép đảo ngược được bảo đảm.
- Cùng nguồn OWASP: muối ngẫu nhiên riêng theo mật khẩu ngăn chia sẻ công sức giữa các bản ghi và chống các bảng tính sẵn phổ dụng; muối được lưu công khai cùng bản băm. Muối phải đủ dài và được tạo đúng để xác suất trùng rất nhỏ; các đầu vào khác nhau về nguyên tắc vẫn có thể băm trùng.
- Băm nhanh cho phép thử ứng viên ngoại tuyến ở quy mô lớn sau khi lộ dữ liệu; thuật toán chuyên dụng với chi phí tính toán, và tùy thiết kế cả bộ nhớ, làm mỗi lần thử đắt hơn, không bảo đảm chống đoán mật khẩu yếu. Việc kiểm tra còn tùy xác thực và quy trình đặt lại an toàn.
- [Password Hashing Competition: kết quả](https://www.password-hashing.net/): Argon2 của Alex Biryukov, Daniel Dinu và Dmitry Khovratovich là người thắng năm 2015. Tên viết chuẩn là Argon2; lời dẫn phiên âm để đọc.
