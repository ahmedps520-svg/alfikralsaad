import SwiftUI

/// First-run disclosure: the employee sees exactly what is shared and when, and chooses.
struct ConsentView: View {
    let onDone: (Bool) -> Void
    private let brand = Color(red: 15/255, green: 118/255, blue: 110/255)

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Image(systemName: "location.circle.fill")
                    .font(.system(size: 64))
                    .foregroundColor(brand)
                    .frame(maxWidth: .infinity)
                    .padding(.top, 40)

                Text("مشاركة الموقع أثناء الدوام")
                    .font(.title2.bold())
                    .frame(maxWidth: .infinity)

                VStack(alignment: .leading, spacing: 14) {
                    point("clock.fill", "يشارك التطبيق موقعك مع جهة العمل **أثناء الدوام فقط**: من تسجيل الحضور حتى تسجيل الانصراف.")
                    point("moon.zzz.fill", "خارج الدوام **لا تتم مشاركة أي موقع**.")
                    point("location.fill", "يظهر مؤشر الموقع الأزرق في أعلى الشاشة طوال فترة المشاركة لتعرف أنها مفعّلة.")
                    point("hand.raised.fill", "يمكنك إيقافها في أي وقت من: الإعدادات ← الفكر الصاعد ← الموقع.")
                }
                .padding(16)
                .background(Color(.secondarySystemBackground))
                .cornerRadius(16)

                Text("Your location is shared with your employer only during your shift (from check-in to check-out). Nothing is shared outside your shift.")
                    .font(.footnote)
                    .foregroundColor(.secondary)
                    .environment(\.layoutDirection, .leftToRight)
                    .multilineTextAlignment(.leading)

                Button { onDone(true) } label: {
                    Text("أوافق").font(.headline).frame(maxWidth: .infinity).padding(.vertical, 14)
                }
                .background(brand).foregroundColor(.white).cornerRadius(14)
                .padding(.top, 6)

                Button { onDone(false) } label: {
                    Text("ليس الآن").font(.subheadline).frame(maxWidth: .infinity).padding(.vertical, 10)
                }
                .foregroundColor(.secondary)
            }
            .padding(24)
        }
        .environment(\.layoutDirection, .rightToLeft)
        .interactiveDismissDisabled()
    }

    private func point(_ icon: String, _ text: LocalizedStringKey) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: icon).foregroundColor(brand).frame(width: 22)
            Text(text).fixedSize(horizontal: false, vertical: true)
        }
    }
}
