import ExpoModulesCore

/// One long, even movement of a view: it goes sideways. Core Animation carries it on by itself, so the app does nothing at all for its frames.
public class MovesModule: Module {
  public func definition() -> ModuleDefinition {
    Name("Moves")
    View(MovesView.self) {
      Prop("from") { (view: MovesView, from: [Double]?) in view.from = from ?? [0, 0] }
      Prop("to") { (view: MovesView, to: [Double]?) in view.to = to ?? [0, 0] }
      Prop("ms") { (view: MovesView, ms: Double?) in view.ms = ms ?? 0 }
      Prop("gone") { (view: MovesView, gone: Double?) in view.gone = gone ?? 0 }
      Prop("still") { (view: MovesView, still: Bool?) in view.still = still ?? false }
      OnViewDidUpdateProps { $0.told() }
    }
  }
}

class MovesView: ExpoView {
  /// From where to where: a part of its own width, and points.
  var from = [0.0, 0.0] { didSet { if from != oldValue { new = true } } }
  var to = [0.0, 0.0] { didSet { if to != oldValue { new = true } } }
  /// How long it takes, how long ago it began, and whether it stands still there.
  var ms = 0.0 { didSet { if ms != oldValue { new = true } } }
  var gone = 0.0 { didSet { if gone != oldValue { new = true } } }
  var still = false { didSet { if still != oldValue { new = true } } }
  /// Something of the movement itself: only that begins it anew, not another colour of what moves.
  private var new = true
  private var began: CFTimeInterval = 0, wide: CGFloat = 0

  func told() {
    guard new else { return }
    new = false
    began = CACurrentMediaTime() - gone / 1000
    play()
  }
  override func layoutSubviews() {
    super.layoutSubviews()
    if bounds.width != wide { play() }
  }
  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil { play() }
  }
  private func play() {
    wide = bounds.width
    layer.removeAnimation(forKey: "moves")
    guard wide > 0, ms > 0 else { return }
    let move = CABasicAnimation(keyPath: "transform.translation.x")
    move.fromValue = Double(wide) * from[0] + from[1]
    move.toValue = Double(wide) * to[0] + to[1]
    move.duration = ms / 1000
    move.fillMode = .both
    move.isRemovedOnCompletion = false // also when the app was away
    if still {
      move.speed = 0
      move.timeOffset = min(gone, ms) / 1000
    } else {
      move.beginTime = layer.convertTime(began, from: nil)
    }
    layer.add(move, forKey: "moves")
  }
}
