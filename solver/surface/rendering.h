#ifndef RENDERING_H
#define RENDERING_H

// Headless stub replacing the Qt/OpenGL renderer.
// TargetOptimization only calls repaint() at the end of the optimization.
class Renderer
{
public:
    void repaint() {}
    void sceneUpdate() {}
    void update() {}
};

#endif // RENDERING_H
