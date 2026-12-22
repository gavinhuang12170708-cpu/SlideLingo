import Foundation
import Vision
import ImageIO

struct Line: Encodable {
    let text: String
    let x, y, w, h: CGFloat
}

let data = FileHandle.standardInput.readDataToEndOfFile()
guard let src = CGImageSourceCreateWithData(data as CFData, nil),
      let attrs = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any],
      let width = attrs[kCGImagePropertyPixelWidth] as? Int,
      let height = attrs[kCGImagePropertyPixelHeight] as? Int,
      width <= 2560, height <= 2560 else { exit(2) }
let request = VNRecognizeTextRequest()
request.recognitionLanguages = ["en-US"]
request.recognitionLevel = .accurate
request.usesLanguageCorrection = true
request.minimumTextHeight = 0.009
do {
    try VNImageRequestHandler(data: data, options: [:]).perform([request])
    let lines = (request.results ?? []).compactMap { obs -> Line? in
        guard let best = obs.topCandidates(1).first, best.confidence >= 0.35 else { return nil }
        let box = obs.boundingBox
        return Line(text: best.string, x: box.minX, y: 1-box.maxY, w: box.width, h: box.height)
    }
    FileHandle.standardOutput.write(try JSONEncoder().encode(lines))
} catch {
    FileHandle.standardError.write(Data(error.localizedDescription.utf8))
    exit(1)
}
