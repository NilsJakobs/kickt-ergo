import SwiftUI

@main
struct KickrErgoApp: App {
    @StateObject private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            RideView()
                .environmentObject(model)
                .preferredColorScheme(.dark)
                .tint(.target)
        }
    }
}
