# Mẫu: Hai mươi lần mở giữa cuốn sổ

## Brief

- Thể loại: bài học ví dụ có giải; khán giả: người mới học tư duy thuật toán.
- Độ dài mục tiêu: khoảng ba phút, 550–650 tiếng nói.
- Câu hỏi trung tâm: vì sao khoảng hai mươi lần đoán đủ tìm một số trong một triệu số đã sắp xếp?
- Lời hứa: nhìn thấy mỗi câu trả lời loại được gần một nửa khả năng và điều kiện để làm vậy.
- Ẩn dụ chính: mở giữa cuốn sổ có các số xếp tăng dần.

## Kế hoạch mạch (throughline)

- **Mỗi câu trả lời có thể loại gần nửa cuốn sổ.** Dựng trò chơi và mời đoán; người xem giữ quy tắc phản hồi lớn hơn hay nhỏ hơn.
- **Hai mươi lần chia đôi đủ thu nhỏ một triệu lựa chọn.** Giải ví dụ và sức mạnh của lũy thừa; người xem phân biệt giới hạn tệ nhất với số lần thực tế.
- **Thứ tự là điều cho phép bỏ qua cả nửa còn lại.** Nêu điều kiện và đối chiếu dữ liệu chưa sắp xếp; trả nghĩa mới cho cuốn sổ.

## Lời dẫn

### Mỗi câu trả lời có thể loại gần nửa cuốn sổ.

Mình mở cuốn sổ dày, trên trang là những số nguyên xếp từ một đến một triệu. Mình viết kín một số vào mảnh giấy úp trên bàn. Bạn đoán; nếu sai, mình sẽ nói số bí mật lớn hơn hay nhỏ hơn. Cứ bắt đầu từ một rồi đếm lên, bạn có thể ngồi đây rất lâu.

Nhưng khoan. Câu trả lời của mình không chỉ cho biết bạn đoán sai. Nó còn cho bạn biết nên bỏ qua phần nào của cuốn sổ. Và chỉ khoảng hai mươi lần đoán là đủ để tìm số ấy, nhờ một điều dễ bỏ qua: các số đã được xếp theo thứ tự.

Bạn hãy đoán xem: với một triệu lựa chọn, một câu hỏi đặt khéo có thể bỏ đi bao nhiêu lựa chọn? Dừng một nhịp và tự chọn một con số trước khi nghe tiếp.

[Dừng một nhịp.]

Gần một nửa. Bạn đoán năm trăm nghìn, số ở giữa. Nếu mình nói lớn hơn, bạn gạch khỏi danh sách cả số vừa đoán lẫn mọi số nhỏ hơn. Nếu mình nói nhỏ hơn, bạn gạch số vừa đoán và mọi số lớn hơn. Đoán đúng thì bạn lật mảnh giấy lên.

Một câu trả lời, nửa cuốn sổ biến mất.

Sau một lần sai, còn nhiều nhất năm trăm nghìn số. Bạn chọn giữa phần còn lại và dùng câu trả lời để giữ một phía. Mỗi câu trả lời sai thu hẹp nơi số bí mật có thể nằm. Hai mươi lần thu hẹp đưa mình đến đâu?

### Hai mươi lần chia đôi đủ thu nhỏ một triệu lựa chọn.

Thử với cuốn sổ nhỏ ghi từ một đến bảy nhé. Bạn đoán bốn; mình nói lớn hơn, còn năm, sáu, bảy. Bạn đoán sáu; mình nói nhỏ hơn, chỉ còn năm. Lần thứ ba bạn đoán năm, mình lật mảnh giấy: đúng rồi.

Trở lại một triệu số. Sau mỗi lần đoán sai, số lựa chọn còn lại nhiều nhất bằng một nửa trước đó, làm tròn xuống. Chia đôi một triệu hai mươi lần, kết quả nhỏ hơn một. Không thể còn một số nguyên nào chưa được xét. Vì số bí mật chắc chắn có trong sổ, bạn đã đoán trúng không muộn hơn lượt thứ hai mươi.

Không cần đoán mò từng trang.

Có một cách đếm tương đương: hai nhân với chính nó hai mươi lần được một triệu không trăm bốn mươi tám nghìn năm trăm bảy mươi sáu, lớn hơn một triệu. Con số này cho thấy hai mươi lần chia đôi đủ sức thu nhỏ tập lựa chọn ban đầu.

```text
Chỉ để hiển thị:
2^20 = 1.048.576 ≥ 1.000.000
```

Hai mươi là giới hạn cho trường hợp này; bạn có thể trúng ngay lần đầu. Phương pháp ấy gọi là tìm kiếm nhị phân. Nhưng cuốn sổ bất kỳ có cho phép bỏ qua một phía không?

### Thứ tự là điều cho phép bỏ qua cả nửa còn lại.

Không. Nếu các số trong sổ bị xáo trộn, việc số bí mật lớn hơn số ở giữa không cho biết nó nằm bên trái hay bên phải trang đang mở. Bỏ một phía lúc ấy có thể bỏ luôn đáp án. Bạn cần xem lần lượt các mục, hoặc sắp xếp dữ liệu trước rồi mới dùng cách chia đôi; việc sắp xếp cũng có chi phí riêng.

Nếu phải lật từng trang để đến giữa, ít phép so sánh chưa chắc khiến toàn bộ việc tìm kiếm nhanh; nếu số cần tìm không có trong sổ, mình dừng khi hết ứng viên.

Điều mình thích là cuốn sổ không trở nên mỏng hơn. Chính thứ tự biến câu trả lời lớn hơn hay nhỏ hơn thành quyền bỏ qua rất nhiều trang. Mỗi lần mở giữa, bạn không chỉ thử một số; bạn dùng cấu trúc của cả cuốn sổ để biết nơi nào không cần tìm nữa.

## Chú giải kỹ thuật

| Đoạn/trích ngắn | Kỹ thuật | Vì sao hiệu quả |
|---|---|---|
| “Mình mở cuốn sổ dày” | 1, 7 | Cảnh hiện tại cũng là ẩn dụ xuyên suốt cho dữ liệu có thứ tự. |
| “Nhưng khoan” | 2, 3 | Chuyển từ đoán lần lượt sang câu hỏi về lượng thông tin. |
| Các tiêu đề trong lời dẫn | 4 | Tiêu đề phát biểu điều người xem sẽ học. |
| “hai mươi lần thu hẹp đưa mình đến đâu” | 6 | Nối trực tiếp cơ chế chia đôi với phép đếm. |
| “hai nhân với chính nó hai mươi lần” | 8, 9 | Nói phép tính bằng lời và đếm lựa chọn cụ thể thay vì tỷ lệ trừu tượng. |
| “Dừng một nhịp” | 10 | Cho người nghe tự dự đoán trước khi tiết lộ. |
| “Điều mình thích” | 13 | Quan điểm cá nhân dẫn vào một nhận xét có nội dung. |
| “cuốn sổ không trở nên mỏng hơn” | 14 | Trở lại vật đầu và đổi cách hiểu về nó. |

## Kiểm tra nội dung

- Với dãy tăng và số mục tiêu chắc chắn có mặt, sau một lần đoán giữa sai, số ứng viên còn lại nhiều nhất là phần nguyên của n/2. Sau k lần sai còn nhiều nhất ⌊n/2ᵏ⌋. Với n = 1.000.000 và k = 20, số này bằng 0; vì mục tiêu có mặt, không thể sai cả 20 lần. Thực tế có thể tìm thấy sớm hơn.
- 2²⁰ = 1.048.576 ≥ 1.000.000; ví dụ 1–7 đi theo nhánh 4, 6, 5 là đúng. Tìm kiếm nhị phân yêu cầu thứ tự tương thích với phép so sánh; dữ liệu xáo trộn không cho phép loại một nửa theo vị trí. Đếm số phép so sánh không bao gồm chi phí truy cập phần tử giữa hoặc sắp xếp trước.
- Khi mục tiêu có thể vắng mặt, thuật toán tiếp tục đến khi tìm thấy hoặc đoạn ứng viên rỗng; không suy luận tìm thấy từ giả thiết có mặt nữa. Tham khảo [NIST Dictionary of Algorithms and Data Structures: binary search](https://xlinux.nist.gov/dads/HTML/binarySearch.html).
